"""Builders for Pack 14 (veh_14_heavy_bus_truck): all 27 buses, coaches, Iveco Daily minibus,
box/reefer/tarpaulin trucks, 40ft container tractor-trailers, 8x4 dump trucks, concrete mixers,
garbage compactors, and articulated knuckle-boom crane trucks.
"""
from __future__ import annotations

from math import atan2, cos, hypot, pi, sin

from vehicles.core import (
    CAR,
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
        b.add((V, F), "plastic_black", flat=True)
        b.add(box(0.025, ar * 0.90, ar * 1.90), "plastic_black", M(x_in, (ymin + rw + ar) * 0.5, wz), flat=True)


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
    # Interior vertical stainless grab rail
    dp.add(cyl(0.012, 0.012, dh * 0.58, 8), "chrome", M(x_side + 0.038, ymid - 0.04, zc + dw * 0.16))
    # Twin tall clear glass panes (for double-leaf bus door)
    gh = dh - 0.42
    for gz in (z0 + dw * 0.27, z0 + dw * 0.73):
        piv.glass().add(box(0.018, gh, dw * 0.41), "glass", M(x_side, y_bot + 0.29 + gh * 0.5, gz))


def _brand_bus_fascia(b, vid, st, Wd, h0, y_belt, y_roof, H, z_f, z_r, is_double_tier=False):
    """Add brand-distinctive front/rear grilles, V-DRL, quad lamps, wipers, destination LED & tucked mirrors."""
    is_ev = bool(st.get("ev") or st.get("v_drl"))
    is_coach = bool(st.get("coach"))
    zf_face = z_f + 0.012
    zr_face = z_r - 0.012

    # Sculpted contoured front & rear bumpers + license plates
    b.add(hs_bevel(box(Wd * 0.93, 0.22, 0.12), 0.028, 2), "paint" if is_ev else "plastic_black", M(0, h0 + 0.12, zf_face - 0.03), tint=1 if is_ev else 0)
    b.add(hs_bevel(box(Wd * 0.93, 0.22, 0.12), 0.028, 2), "paint" if is_ev else "plastic_black", M(0, h0 + 0.13, zr_face + 0.03), tint=1 if is_ev else 0)
    b.add(box(0.54, 0.126, 0.016), "plastic_black", M(0, h0 + 0.12, zf_face + 0.028), flat=True)
    b.add(box(0.35, 0.180, 0.016), "plastic_black", M(0, h0 + 0.15, zr_face - 0.028), flat=True)

    # Rear tail lamp blades + amber corners
    for sx in (1, -1):
        b.add(hs_bevel(box(0.24, 0.14, 0.045), 0.012, 2), "lens_red", M(sx * (Wd * 0.35), h0 + 0.44, zr_face))
        b.add(box(0.08, 0.11, 0.035), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.56, zr_face + 0.005), flat=True)

    if is_ev:
        # VinBus (bus_vinbus_thaco_6view_v2): glossy black mask + chrome V-wing + V-DRL + quad round headlamps
        b.add(hs_bevel(box(Wd * 0.88, 0.32, 0.04), 0.015, 2), "plastic_black", M(0, h0 + 0.50, zf_face - 0.01))
        for sx in (1, -1):
            b.add(sweep([(0.0, h0 + 0.43, zf_face + 0.018), (sx * Wd * 0.38, h0 + 0.56, zf_face - 0.005)], 0.014, 6), "chrome")
            b.add(sweep([(0.0, h0 + 0.41, zf_face + 0.016), (sx * Wd * 0.38, h0 + 0.54, zf_face - 0.006)], 0.009, 6), "led_drl")
            # Quad round projector headlights inside black cheek pockets
            for off_x in (0.29, 0.37):
                b.add(cyl(0.034, 0.036, 0.03, 12), "glass_lamp", M(sx * (Wd * off_x), h0 + 0.36, zf_face + 0.004, pi / 2))
            b.add(box(0.07, 0.06, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.41, zf_face - 0.01), flat=True)
            # Rear black surround + V-logo + vertical tail blades
            b.add(sweep([(0.0, h0 + 0.62, zr_face - 0.015), (sx * 0.18, h0 + 0.72, zr_face)], 0.012, 6), "chrome")
            b.add(box(0.045, 0.28, 0.03), "lens_red", M(sx * (Wd * 0.42), h0 + 0.68, zr_face - 0.005), flat=True)
        # Upper amber destination LED display (`E03 VINBUS`)
        b.add(hs_bevel(box(Wd * 0.76, 0.22, 0.05), 0.010, 2), "plastic_black", M(0, y_roof - 0.08, zf_face - 0.14))
        b.add(box(Wd * 0.64, 0.14, 0.025), "#ffb347", M(0, y_roof - 0.08, zf_face - 0.118), flat=True)
        b.add(box(Wd * 0.56, 0.12, 0.025), "#ffb347", M(0, y_roof - 0.10, zr_face + 0.04), flat=True)
    elif "mercedes" in vid:
        # Mercedes-Benz OH: wide 3-slat chrome grille + hollow chrome 3-pointed star ring
        b.add(hs_bevel(box(Wd * 0.58, 0.28, 0.035), 0.010, 2), "plastic_black", M(0, h0 + 0.48, zf_face - 0.005))
        for k in range(3):
            b.add(box(Wd * 0.54, 0.018, 0.020), "chrome", M(0, h0 + 0.39 + k * 0.085, zf_face + 0.012), flat=True)
        # Hollow 3-pointed star ring
        r_st = 0.088
        b.add(sweep([(r_st * cos(a), h0 + 0.50 + r_st * sin(a), zf_face + 0.018) for a in [2 * pi * i / 14 for i in range(15)]], 0.010, 6), "chrome")
        for a in (pi * 0.5, pi * 1.167, pi * 1.833):
            b.add(sweep([(0.0, h0 + 0.50, zf_face + 0.018), (r_st * cos(a), h0 + 0.50 + r_st * sin(a), zf_face + 0.018)], 0.008, 6), "chrome")
        for sx in (1, -1):
            b.add(hs_bevel(box(0.28, 0.12, 0.04), 0.012, 2), "glass_lamp", M(sx * (Wd * 0.36), h0 + 0.36, zf_face + 0.004))
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.43), h0 + 0.36, zf_face - 0.01), flat=True)
    elif "hyundai" in vid:
        # Hyundai Universe: sculpted sweeping chrome gull-wing brow + dark mesh intake
        b.add(hs_bevel(box(Wd * 0.84, 0.28, 0.035), 0.012, 2), "plastic_black", M(0, h0 + 0.48, zf_face - 0.005))
        for sx in (1, -1):
            b.add(sweep([(0.0, h0 + 0.54, zf_face + 0.018), (sx * Wd * 0.38, h0 + 0.45, zf_face - 0.002)], 0.018, 6), "chrome")
            b.add(sweep([(0.0, h0 + 0.44, zf_face + 0.014), (sx * Wd * 0.28, h0 + 0.38, zf_face)], 0.012, 6), "chrome")
            b.add(hs_bevel(box(0.28, 0.14, 0.045), 0.012, 2), "glass_lamp", M(sx * (Wd * 0.36), h0 + 0.34, zf_face + 0.005))
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.34, zf_face - 0.01), flat=True)
    elif "hino" in vid:
        # Hino RK: Hino V-smile grille + winged H emblem + wide swept headlamps
        b.add(hs_bevel(box(Wd * 0.64, 0.24, 0.035), 0.012, 2), "plastic_black", M(0, h0 + 0.44, zf_face - 0.005))
        for sx in (1, -1):
            b.add(sweep([(0.0, h0 + 0.44, zf_face + 0.014), (sx * Wd * 0.30, h0 + 0.50, zf_face)], 0.014, 6), "chrome")
            b.add(hs_bevel(box(0.28, 0.12, 0.045), 0.012, 2), "glass_lamp", M(sx * (Wd * 0.35), h0 + 0.36, zf_face + 0.005))
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.36, zf_face - 0.01), flat=True)
        b.add(hs_bevel(box(Wd * 0.66, 0.20, 0.045), 0.010, 2), "plastic_black", M(0, y_roof - 0.07, zf_face - 0.14))
        b.add(box(Wd * 0.54, 0.13, 0.025), "#ffb347", M(0, y_roof - 0.07, zf_face - 0.12), flat=True)
    elif "isuzu" in vid:
        # Isuzu Samco: twin-slot bold silver grille + swept headlamps
        b.add(hs_bevel(box(Wd * 0.62, 0.24, 0.035), 0.010, 2), "plastic_black", M(0, h0 + 0.44, zf_face - 0.005))
        for k in range(2):
            b.add(box(Wd * 0.56, 0.034, 0.020), "chrome", M(0, h0 + 0.38 + k * 0.10, zf_face + 0.012), flat=True)
        for sx in (1, -1):
            b.add(hs_bevel(box(0.26, 0.12, 0.045), 0.012, 2), "glass_lamp", M(sx * (Wd * 0.35), h0 + 0.36, zf_face + 0.005))
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.36, zf_face - 0.01), flat=True)
        b.add(hs_bevel(box(Wd * 0.66, 0.20, 0.045), 0.010, 2), "plastic_black", M(0, y_roof - 0.07, zf_face - 0.14))
        b.add(box(Wd * 0.54, 0.13, 0.025), "#ffb347", M(0, y_roof - 0.07, zf_face - 0.12), flat=True)
    else:
        # Thaco City & Thaco Mobihome: sculpted Thaco chrome-wing trapezoid grille + destination LED
        b.add(hs_bevel(box(Wd * 0.68, 0.26, 0.035), 0.012, 2), "plastic_black", M(0, h0 + 0.46, zf_face - 0.005))
        for k in range(3):
            b.add(box(Wd * (0.60 - k * 0.05), 0.020, 0.020), "chrome", M(0, h0 + 0.38 + k * 0.07, zf_face + 0.012), flat=True)
        b.add(cyl(0.065, 0.065, 0.020, 14), "chrome", M(0, h0 + 0.48, zf_face + 0.016, pi / 2))
        for sx in (1, -1):
            b.add(hs_bevel(box(0.30, 0.13, 0.045), 0.012, 2), "glass_lamp", M(sx * (Wd * 0.35), h0 + 0.37, zf_face + 0.005))
            b.add(box(0.08, 0.09, 0.03), "lens_amber", M(sx * (Wd * 0.42), h0 + 0.37, zf_face - 0.01), flat=True)
        led_y = (y_belt + 0.92) if is_double_tier else (y_roof - 0.07)
        led_z = (zf_face - 0.08) if is_double_tier else (zf_face - 0.14)
        b.add(hs_bevel(box(Wd * 0.68, 0.18, 0.045), 0.010, 2), "plastic_black", M(0, led_y, led_z))
        b.add(box(Wd * 0.56, 0.11, 0.025), "#ffb347", M(0, led_y, led_z + 0.02), flat=True)

    if is_coach:
        # Rear engine louvers + twin chrome exhaust tips
        for k in range(5):
            b.add(box(Wd * 0.54, 0.022, 0.02), "steel_dark", M(0, h0 + 0.42 + k * 0.075, zr_face - 0.004), flat=True)
        for sx in (1, -1):
            b.add(cyl(0.04, 0.04, 0.14, 10), "chrome", M(sx * 0.62, h0 + 0.08, zr_face - 0.03, pi / 2))

    # Front windshield wipers & tucked forward-swept bus mirrors (inside full spec width!)
    for sx in (-0.42, 0.42):
        b.add(box(0.58, 0.018, 0.018), "rubber", M(sx, y_belt + 0.06, zf_face - 0.01, 0, 0, 0.08), flat=True)
    m_x_in = Wd * 0.5 - 0.02
    m_x_out = Wd * 0.5 + 0.042
    for sx in (1, -1):
        b.add(sweep([(sx * m_x_in, y_roof - 0.18, zf_face - 0.22), (sx * m_x_out, y_roof - 0.15, zf_face + 0.04)], 0.013, 6), "steel_dark")
        b.add(hs_bevel(box(0.068, 0.26, 0.055), 0.012, 2), "plastic_black", M(sx * m_x_out, y_roof - 0.26, zf_face + 0.05))
        b.add(box(0.052, 0.20, 0.012), "chrome", M(sx * m_x_out, y_roof - 0.26, zf_face + 0.020), flat=True)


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
        B.wheel("wheel_f" + nm, (sx * (hw - 0.12), rw, zf), rw, 0.22, steer=True, style="heavy", side=sx)
        B.wheel("wheel_r" + nm, (sx * (hw - 0.20), rw, zr), rw, 0.22, style="heavy", dual=True, side=sx)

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

    # Left (+X) wall behind driver door + right (-X) wall ahead/behind sliding door
    holes_l = [(zr - ar, zr + ar, ar, rw), (zf - ar, zf + ar, ar, rw), (z_cab_b, z_ws_bot - 0.02, 0.0, 0.0)]
    holes_r = [(zr - ar, zr + ar, ar, rw), (zf - ar, zf + ar, ar, rw), (df_z0, df_z1, 0.0, 0.0)]
    _add_side_wall_segments(b, 1, hw, h0, y_belt, z_rear + 0.08, zf + 0.08, holes_l, taper_bot=0.04)
    _add_side_wall_segments(b, -1, -hw, h0, y_belt, z_rear + 0.08, zf + 0.08, holes_r, taper_bot=0.04)

    # Sloped semi-bonnet Iveco Daily nose hood (cleanly tapering forward & down)
    nose_secs = [
        rsec(Wd_body * 0.84, h0 + 0.06, y_belt - 0.34, z_front, 0.14),
        rsec(Wd_body * 0.92, h0 + 0.04, y_belt - 0.16, zf + 0.22, 0.16),
        rsec(Wd_body * 0.99, h0, y_belt + 0.01, z_ws_bot + 0.04, 0.16),
    ]
    b.add(hs_subd(loft(nose_secs), 1, 0.012), "paint", tint=1)

    # Iveco Daily signature front grille, swept headlamps, bumper & plate
    b.add(hs_bevel(box(Wd_body * 0.95, 0.20, 0.14), 0.025, 2), "plastic_black", M(0, h0 + 0.12, z_front - 0.03))
    b.add(box(0.54, 0.126, 0.016), "plastic_black", M(0, h0 + 0.12, z_front + 0.042), flat=True)
    B.plate("F", (0.0, h0 + 0.12, z_front + 0.054), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))
    b.add(hs_bevel(box(Wd_body * 0.56, 0.19, 0.04), 0.010, 2), "plastic_black", M(0, h0 + 0.44, z_front - 0.06, -0.18))
    for k in range(3):
        b.add(box(Wd_body * 0.50, 0.018, 0.02), "chrome", M(0, h0 + 0.38 + k * 0.055, z_front - 0.045, -0.18), flat=True)
    for sx in (1, -1):
        b.add(hs_bevel(box(0.28, 0.11, 0.05), 0.012, 2), "glass_lamp", M(sx * (hw * 0.72), h0 + 0.42, z_front - 0.12, -0.15, sx * 0.20))
        b.add(box(0.08, 0.08, 0.035), "lens_amber", M(sx * (hw * 0.88), h0 + 0.42, z_front - 0.18, -0.10, sx * 0.28), flat=True)
        b.add(hs_bevel(box(0.20, 0.12, 0.045), 0.010, 2), "lens_red", M(sx * (hw - 0.16), h0 + 0.48, z_rear - 0.005))
        b.add(box(0.08, 0.09, 0.035), "lens_amber", M(sx * (hw - 0.16), h0 + 0.60, z_rear), flat=True)

    # Rear lower bumper + rear corner pillars framing barn door aperture
    b.add(hs_bevel(box(Wd_body * 0.96, 0.20, 0.12), 0.022, 2), "plastic_black", M(0, h0 + 0.12, z_rear + 0.03))
    for sx in (1, -1):
        b.add(box(0.11, y_roof - h0, 0.14), "paint", M(sx * (hw - 0.055), 0.5 * (h0 + y_roof), z_rear + 0.07), flat=True, tint=1)
        b.add(sweep([(sx * (hw - 0.04), y_belt, z_ws_bot), (sx * (hw - 0.07), y_roof + 0.02, z_ws_top)], 0.048, 6), "paint", tint=1)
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
        b.add(box(0.040, win_h + 0.04, 0.06), "plastic_black", M(hw - 0.015, win_yc, mz), flat=True)
        if not (df_z0 - 0.06 <= mz <= df_z1 + 0.06):
            b.add(box(0.040, win_h + 0.04, 0.06), "plastic_black", M(-(hw - 0.015), win_yc, mz), flat=True)

    # Raked curved front windshield + wipers
    ws_grid = [[(wx, y_belt + 0.02, z_ws_bot + 0.01 - 0.02 * wx * wx), (wx * 0.94, y_roof - 0.02, z_ws_top + 0.01 - 0.02 * wx * wx)]
               for wx in (-hw + 0.07, -hw * 0.3, hw * 0.3, hw - 0.07)]
    g.add(solid_loft(ws_grid, 0.016), "glass")
    for sx in (-0.34, 0.34):
        b.add(box(0.48, 0.016, 0.016), "rubber", M(sx, y_belt + 0.05, z_ws_bot + 0.02, 0, 0, 0.08), flat=True)

    # Rounded sculpted roof shell + sleek low-profile AC pod (top = H)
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
    mx = Wd * 0.5 - 0.038
    dlp.add(sweep([(hw - 0.01, y_belt + 0.04, z_ws_bot - 0.08), (mx, y_belt + 0.08, z_ws_bot - 0.02)], 0.010, 6), "steel_dark")
    dlp.add(hs_bevel(box(0.056, 0.22, 0.095), 0.010, 2), "plastic_black", M(mx, y_belt + 0.16, z_ws_bot - 0.01))
    # Matching right-side (-X) mirror on A-pillar
    b.add(sweep([(-(hw - 0.01), y_belt + 0.04, z_ws_bot - 0.08), (-mx, y_belt + 0.08, z_ws_bot - 0.02)], 0.010, 6), "steel_dark")
    b.add(hs_bevel(box(0.056, 0.22, 0.095), 0.010, 2), "plastic_black", M(-mx, y_belt + 0.16, z_ws_bot - 0.01))

    # Openable right-side passenger sliding door (`door_f`) + stepwell
    b.add(box(0.28, 0.04, df_z1 - df_z0), "steel_dark", M(-(hw - 0.16), h0 + 0.06, 0.5 * (df_z0 + df_z1)), flat=True)
    b.add(box(0.22, 0.04, df_z1 - df_z0), "steel_dark", M(-(hw - 0.26), 0.5 * (h0 + y_floor), 0.5 * (df_z0 + df_z1)), flat=True)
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
    B.anchors["seat3"] = (row_x, seat_y, row_zs[1])
    B.anchors["seat4"] = (-row_x, seat_y, row_zs[2])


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

    # Body shell width slightly narrower than mirror-to-mirror spec width Wd so mirrors stay within Wd!
    Wd_body = Wd - 0.14
    hw = Wd_body * 0.5

    h0 = max(0.28, rw * 0.62)
    ar = rw + 0.095
    zf = L * 0.5 - max(0.90, 0.21 * L)
    zr = zf - wb

    y_floor = max(2 * rw + 0.08, h0 + 0.72) if is_coach else h0 + 0.38
    y_belt = y_floor + (0.62 if is_coach else 0.54)
    y_roof_cap = H - (0.20 if has_ac else 0.08)
    y_roof = y_roof_cap - 0.20

    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (hw - 0.14), rw, zf), rw, 0.29, steer=True, style="heavy", side=sx)
        B.wheel("wheel_r" + nm, (sx * (hw - 0.22), rw, zr), rw, 0.29, style="heavy", dual=True, side=sx)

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
                lp.add(box(0.018, 0.032, 0.12), "chrome", M(sx * (hw + 0.004), lug_y0 + 0.12, lzc), flat=True)
    else:
        holes_l = [(zr - ar, zr + ar, ar, rw), (zf - ar, zf + ar, ar, rw)]
        holes_r = list(holes_l) + [(z0, z1, 0.0, 0.0) for _, z0, z1 in door_specs]
        if is_coach:
            for sx in (1, -1):
                for kz in range(3):
                    lz = zr + ar + 0.35 + kz * (zf - zr - 2 * ar - 0.70) / 2.0
                    if lz < zf - ar - 0.25:
                        b.add(box(0.015, 0.015, 0.90), "steel_dark", M(sx * (hw + 0.002), h0 + 0.52, lz), flat=True)
                        b.add(box(0.020, 0.032, 0.09), "chrome", M(sx * (hw + 0.005), h0 + 0.20, lz), flat=True)

    # Sculpted body side skirts with curved arch cutouts & gentle rocker taper
    _add_side_wall_segments(b, 1, hw, h0, y_belt, z_rear + 0.16, z_front - 0.18, holes_l, taper_bot=0.045)
    _add_side_wall_segments(b, -1, -hw, h0, y_belt, z_rear + 0.16, z_front - 0.18, holes_r, taper_bot=0.045)

    # Stepwells + double-leaf pneumatic plug-sliding doors (`door_f`, `door_m`)
    y_door_top = y_roof - 0.04
    for dname, z0, z1 in door_specs:
        b.add(box(0.32, 0.04, z1 - z0), "steel_dark", M(-(hw - 0.18), h0 + 0.06, 0.5 * (z0 + z1)), flat=True)
        b.add(box(0.24, 0.04, z1 - z0), "steel_dark", M(-(hw - 0.30), 0.5 * (h0 + y_floor), 0.5 * (z0 + z1)), flat=True)
        _add_bus_door(B, dname, -(hw - 0.022), h0 + 0.05, y_door_top, z0, z1, tinted=not is_ev)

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

    # Flush dark DLO window border & panes
    win_h = y_roof - y_belt - 0.04
    win_yc = 0.5 * (y_belt + y_roof)
    # Left (+X) continuous panoramic window strip + dark DLO framing + mullions
    g.add(box(0.020, win_h, (z_ws_top - 0.04) - (z_rear + 0.18)), "glass", M(hw - 0.028, win_yc, 0.5 * (z_ws_top + z_rear + 0.14)))
    b.add(box(0.026, 0.05, (z_ws_top - 0.04) - (z_rear + 0.16)), "plastic_black", M(hw - 0.022, y_belt + 0.025, 0.5 * (z_ws_top + z_rear + 0.12)), flat=True)
    b.add(box(0.026, 0.05, (z_ws_top - 0.04) - (z_rear + 0.16)), "plastic_black", M(hw - 0.022, y_roof - 0.025, 0.5 * (z_ws_top + z_rear + 0.12)), flat=True)

    n_bays = max(4, int(round(L / 1.55)))
    for k in range(1, n_bays):
        mz = z_rear + 0.22 + k * ((z_ws_top - z_rear - 0.36) / n_bays)
        b.add(box(0.036, win_h + 0.04, 0.065), "plastic_black", M(hw - 0.018, win_yc, mz), flat=True)
        if not any(z0 - 0.06 <= mz <= z1 + 0.06 for _, z0, z1 in door_specs):
            b.add(box(0.036, win_h + 0.04, 0.065), "plastic_black", M(-(hw - 0.018), win_yc, mz), flat=True)

    # Right (-X) window segments & DLO rails between door openings
    cur_z = z_rear + 0.18
    for _, z0, z1 in sorted(door_specs, key=lambda d: d[1]):
        if z0 > cur_z + 0.08:
            g.add(box(0.020, win_h, z0 - cur_z), "glass", M(-(hw - 0.028), win_yc, 0.5 * (cur_z + z0)))
            b.add(box(0.026, 0.05, z0 - cur_z), "plastic_black", M(-(hw - 0.022), y_belt + 0.025, 0.5 * (cur_z + z0)), flat=True)
            b.add(box(0.026, 0.05, z0 - cur_z), "plastic_black", M(-(hw - 0.022), y_roof - 0.025, 0.5 * (cur_z + z0)), flat=True)
        cur_z = max(cur_z, z1)
    if z_ws_top - 0.04 > cur_z + 0.08:
        seg_l = (z_ws_top - 0.04) - cur_z
        seg_c = 0.5 * (cur_z + z_ws_top - 0.04)
        g.add(box(0.020, win_h, seg_l), "glass", M(-(hw - 0.028), win_yc, seg_c))
        b.add(box(0.026, 0.05, seg_l), "plastic_black", M(-(hw - 0.022), y_belt + 0.025, seg_c), flat=True)
        b.add(box(0.026, 0.05, seg_l), "plastic_black", M(-(hw - 0.022), y_roof - 0.025, seg_c), flat=True)

    # Front windshield: 2-tier panoramic sleeper windshield on Mobihome vs curved panoramic on all other buses
    if is_mobihome:
        y_split_lo = y_belt + 0.78
        y_split_hi = y_belt + 1.04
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
        # Sleeper-bus mid-level side sash accent
        for sx in (1, -1):
            b.add(box(0.032, 0.06, L * 0.78), "paint", M(sx * (hw - 0.015), 0.5 * (y_split_lo + y_split_hi), -0.25), flat=True, tint=1)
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
        # VinBus (bus_vinbus_thaco_6view_v2): cyan roof swoosh + diagonal silver/cyan lower skirt waves
        for sx in (1, -1):
            b.add(box(0.022, 0.055, L * 0.56), "#00a89c", M(sx * (hw - 0.03), y_roof + 0.03, -L * 0.08), flat=True)
            b.add(sweep([(sx * (hw + 0.004), h0 + 0.08, zf + ar + 0.15), (sx * (hw + 0.004), y_belt - 0.04, zf - ar - 0.10)], 0.016, 6), "#d8dfe6")
            b.add(sweep([(sx * (hw + 0.004), h0 + 0.08, zr - ar - 0.10), (sx * (hw + 0.004), y_belt - 0.04, zr + ar + 0.15)], 0.016, 6), "#00a89c")
    else:
        for sx in (1, -1):
            _add_side_wall_segments(b, sx, hw + 0.003, y_belt - 0.22, y_belt - 0.10, z_rear + 0.20, z_front - 0.22,
                                    holes_r if sx < 0 else holes_l, mat="#f2f0e8", tint=0, thick=0.014)

    # Streamlined sloped aerodynamic rooftop AC / battery pod (top = H)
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
            b.add(cyl(0.20, 0.20, 0.025, 14), "steel_dark", M(0, H - 0.012, pod_zc - 0.55 + k * 0.55))

    _brand_bus_fascia(b, vid, st, Wd_body, h0, y_belt, y_roof, H, z_front, z_rear, is_double_tier=is_mobihome)
    B.plate("F", (0.0, h0 + 0.12, z_front + 0.048), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))
    B.plate("R", (0.0, h0 + 0.15, z_rear - 0.048), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

    # Full hollow interior: floor, cockpit, driver seat, 2x2 passenger rows, grab rails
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

    row_z0 = min(seat_z - 1.20, zf - ar - 0.28) if not is_coach else (seat_z - 1.45)
    row_z1 = (zr + ar + 0.28) if not is_coach else (z_rear + 0.85)
    if row_z0 - row_z1 < 1.2:
        row_z0 = seat_z - 1.10
        row_z1 = z_rear + 0.95
    n_rows = max(3, int((row_z0 - row_z1) / 0.92))
    row_col = "#7a2c2c" if is_coach else "#265a8c"
    row_x = Wd_body * 0.25
    row_y = y_floor + CAR["seat_h"]
    row_zs = [row_z0 - k * (row_z0 - row_z1) / max(1, n_rows - 1) for k in range(n_rows)]
    for rz in row_zs:
        for sx in (1, -1):
            intr.add(box(0.72, 0.11, 0.42), row_col, M(sx * row_x, row_y - 0.05, rz), flat=True)
            intr.add(box(0.70, 0.56, 0.09), row_col, M(sx * row_x, row_y + 0.25, rz - 0.20, -0.10), flat=True)
            if is_mobihome:
                intr.add(box(0.68, 0.09, 0.52), row_col, M(sx * row_x, row_y + 0.86, rz - 0.04), flat=True)
    for sx in (1, -1):
        intr.add(cyl(0.015, 0.015, L * 0.65, 8), "#e8b824" if is_ev else "alu", M(sx * 0.46, y_roof - 0.28, -0.25, pi / 2, 0, 0))
        for rz in (row_zs[0], row_zs[-1]):
            intr.add(cyl(0.015, 0.015, y_roof - y_floor - 0.28, 6), "#e8b824" if is_ev else "alu", M(sx * 0.46, 0.5 * (y_roof + y_floor) - 0.14, rz + 0.22))

    B.anchors["seat2"] = (-row_x, row_y, row_zs[0])
    B.anchors["seat3"] = (row_x, row_y, row_zs[min(1, len(row_zs) - 1)])
    B.anchors["seat4"] = (-row_x, row_y, row_zs[min(2, len(row_zs) - 1)])


def _build_truck_cab_and_chassis(B, sp, cab_len, z_front, z_rear, ax_cfg="4x2", sleeper=False, nose_semi=False, deflector=False, beacon=False, skip_rear_plate=False):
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

    # Exposed steel ladder frame rails + crossmembers + fuel tank + battery box + spare wheel + rear tailbar
    rail_x = Wd * 0.21
    rail_len = (z_front - 0.14) - (z_rear + 0.06)
    rail_zc = 0.5 * (z_front - 0.14 + z_rear + 0.06)
    for sx in (1, -1):
        b.add(box(0.085, 0.18, rail_len), "steel_dark", M(sx * rail_x, y_frame - 0.06, rail_zc), flat=True)
        b.add(box(0.52, 0.04, 0.52), "rubber", M(sx * wx_r, rw + rw + 0.06, zr), flat=True)
        b.add(box(0.50, 0.34, 0.025), "rubber", M(sx * wx_r, rw * 0.55, zr - rw - 0.22), flat=True)
    tank_z = 0.5 * (zf + zr)
    b.add(hs_bevel(box(0.34, 0.34, 0.90), 0.04, 2), "alu", M(rail_x + 0.22, y_frame - 0.12, tank_z))
    b.add(hs_bevel(box(0.30, 0.30, 0.60), 0.03, 2), "steel_dark", M(-(rail_x + 0.20), y_frame - 0.12, tank_z))
    b.add(cyl(0.042, 0.042, zf - zr, 8), "steel_dark", M(0, rw + 0.08, 0.5 * (zf + zr), pi / 2))
    b.add(cyl(0.065, 0.065, Wd * 0.68, 10), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
    b.add(sphere(0.15, 10, 6), "steel_dark", M(0, rw, zr))
    if not skip_rear_plate:
        b.add(box(Wd * 0.82, 0.12, 0.08), "steel_dark", M(0, max(0.38, y_frame - 0.22), z_rear + 0.06), flat=True)
        for sx in (1, -1):
            b.add(box(0.32, 0.11, 0.05), "plastic_black", M(sx * (Wd * 0.32), max(0.46, y_frame - 0.12), z_rear + 0.03), flat=True)
            b.add(box(0.17, 0.085, 0.025), "lens_red", M(sx * (Wd * 0.35), max(0.46, y_frame - 0.12), z_rear + 0.005), flat=True)
            b.add(box(0.08, 0.085, 0.025), "lens_amber", M(sx * (Wd * 0.24), max(0.46, y_frame - 0.12), z_rear + 0.005), flat=True)
        b.add(box(0.35, 0.180, 0.016), "plastic_black", M(0, max(0.44, y_frame - 0.14), z_rear + 0.016), flat=True)
        B.plate("R", (0.0, max(0.44, y_frame - 0.14), z_rear + 0.004), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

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
        b.add(hs_bevel(box(0.22, 0.11, 0.04), 0.01, 2), "glass_lamp", M(sx * (cab_hw * 0.72), y_cab_floor + 0.04, z_nose))
        b.add(box(0.075, 0.095, 0.03), "lens_amber", M(sx * (cab_hw * 0.87), y_cab_floor + 0.04, z_nose - 0.02), flat=True)
        b.add(box(0.11, 0.055, 0.02), "glass_lamp", M(sx * (cab_hw * 0.72), bmp_y - 0.02, z_nose + 0.048), flat=True)
        # Curved front cab wheelhouse arch liner + black fender eyebrow + cab boarding step pocket behind wheel
        _arch_well(b, cab_w, rw, zf, ar_f, y_cab_sill - 0.04, depth=0.28, n=8)
        arch_pts = [(sx * (cab_hw + 0.004), max(y_cab_sill - 0.04, rw + sin(a) * ar_f), zf + cos(a) * ar_f)
                    for a in [0.15 + (pi - 0.30) * k / 8 for k in range(9)]]
        b.add(sweep(arch_pts, 0.024, 6), "plastic_black")
        # Rear cab boarding step well behind front wheel + cheek vent pocket
        step_z = min(z_ws_bot - 0.20, zf - ar_f * 0.55)
        b.add(box(0.12, 0.04, 0.36), "steel_dark", M(sx * (cab_hw - 0.02), y_cab_floor - 0.18, step_z), flat=True)
        b.add(box(0.03, 0.14, 0.24), "plastic_black", M(sx * (cab_hw - 0.01), y_cab_floor - 0.08, step_z), flat=True)
        b.add(box(0.03, 0.22, 0.05), "plastic_black", M(sx * (cab_hw - 0.01), y_cab_floor + 0.26, z_nose - 0.08), flat=True)

    # Distinct brand grille signatures across all 9 VN heavy truck brands
    gr_y = y_cab_floor + 0.28
    if "hino" in vid:
        # Hino (truck_hino_isuzu_6view): sculpted V-smile grille + winged H emblem
        b.add(hs_bevel(box(cab_w * 0.56, 0.24, 0.032), 0.010, 2), "plastic_black", M(0, gr_y, z_nose + 0.004))
        for sx in (1, -1):
            b.add(sweep([(0.0, gr_y - 0.04, z_nose + 0.020), (sx * cab_w * 0.27, gr_y + 0.05, z_nose + 0.008)], 0.013, 6), "chrome")
        b.add(box(cab_w * 0.46, 0.024, 0.018), "chrome", M(0, gr_y + 0.07, z_nose + 0.014), flat=True)
        b.add(cyl(0.046, 0.046, 0.018, 12), "chrome", M(0, gr_y + 0.03, z_nose + 0.022, pi / 2))
    elif "isuzu" in vid:
        # Isuzu: twin stacked wide horizontal silver/chrome bars + vertical center ribs
        b.add(box(cab_w * 0.60, 0.23, 0.03), "plastic_black", M(0, gr_y, z_nose + 0.004), flat=True)
        for k in range(2):
            b.add(box(cab_w * 0.56, 0.036, 0.02), "chrome", M(0, gr_y - 0.055 + k * 0.105, z_nose + 0.018), flat=True)
        for vx in (-0.12, 0.12):
            b.add(box(0.022, 0.18, 0.02), "plastic_black", M(vx * cab_w, gr_y, z_nose + 0.022), flat=True)
    elif "fuso" in vid:
        # Mitsubishi Fuso Canter: black V-shield + twin chrome mustache slats + 3-diamond badge
        b.add(hs_bevel(box(cab_w * 0.60, 0.26, 0.032), 0.012, 2), "plastic_black", M(0, gr_y, z_nose + 0.004))
        for sx in (1, -1):
            b.add(sweep([(sx * 0.06, gr_y + 0.04, z_nose + 0.018), (sx * cab_w * 0.28, gr_y - 0.04, z_nose + 0.006)], 0.012, 6), "chrome")
        b.add(box(0.07, 0.07, 0.02), "chrome", M(0, gr_y + 0.05, z_nose + 0.020, 0, 0, pi / 4), flat=True)
    elif "hyundai" in vid:
        # Hyundai Porter/Mighty/Crane: trapezoid black mesh + upper chrome wing bar
        b.add(hs_bevel(box(cab_w * 0.58, 0.24, 0.030), 0.010, 2), "plastic_black", M(0, gr_y - 0.02, z_nose + 0.004))
        b.add(box(cab_w * 0.56, 0.028, 0.020), "chrome", M(0, gr_y + 0.08, z_nose + 0.018), flat=True)
        for sx in (1, -1):
            b.add(sweep([(0.0, gr_y + 0.07, z_nose + 0.020), (sx * cab_w * 0.25, gr_y - 0.06, z_nose + 0.010)], 0.009, 6), "chrome")
    elif "kia" in vid:
        # Kia Frontier: pinched Tiger Nose grille surround
        b.add(hs_bevel(box(cab_w * 0.56, 0.18, 0.030), 0.010, 2), "plastic_black", M(0, gr_y - 0.02, z_nose + 0.004))
        for sy in (1, -1):
            b.add(sweep([(-cab_w * 0.26, gr_y - 0.02 + sy * 0.07, z_nose + 0.014),
                         (0.0, gr_y - 0.02 + sy * 0.045, z_nose + 0.020),
                         (cab_w * 0.26, gr_y - 0.02 + sy * 0.07, z_nose + 0.014)], 0.010, 6), "chrome")
    elif "thaco" in vid:
        # Thaco Ollin: bold twin chrome wings + round Thaco emblem
        b.add(box(cab_w * 0.58, 0.24, 0.030), "plastic_black", M(0, gr_y, z_nose + 0.004), flat=True)
        for k in range(2):
            b.add(box(cab_w * 0.52, 0.024, 0.020), "chrome", M(0, gr_y - 0.04 + k * 0.09, z_nose + 0.018), flat=True)
        b.add(cyl(0.048, 0.048, 0.02, 12), "chrome", M(0, gr_y + 0.02, z_nose + 0.022, pi / 2))
    elif "faw" in vid:
        # FAW: tall shield grille with vertical chrome teeth + sun visor
        b.add(box(cab_w * 0.54, 0.36, 0.03), "plastic_black", M(0, gr_y + 0.04, z_nose + 0.004), flat=True)
        for kx in range(-2, 3):
            b.add(box(0.022, 0.30, 0.02), "chrome", M(kx * cab_w * 0.09, gr_y + 0.04, z_nose + 0.018), flat=True)
        b.add(box(cab_w * 0.88, 0.07, 0.14), "plastic_black", M(0, cab_roof_y - 0.04, z_ws_top + 0.08), flat=True)
    elif "foton" in vid:
        # Foton Auman: wide V-stepped 3-bar chrome grille + diamond emblem + visor
        b.add(box(cab_w * 0.62, 0.36, 0.03), "plastic_black", M(0, gr_y + 0.04, z_nose + 0.004), flat=True)
        for k in range(3):
            b.add(box(cab_w * (0.44 + k * 0.07), 0.026, 0.02), "chrome", M(0, gr_y - 0.06 + k * 0.10, z_nose + 0.018), flat=True)
        b.add(box(cab_w * 0.88, 0.07, 0.14), "plastic_black", M(0, cab_roof_y - 0.04, z_ws_top + 0.08), flat=True)
    else:
        # Howo / Sinotruk armored 4-bar V-shield + sun visor
        b.add(box(cab_w * 0.56, 0.40, 0.03), "plastic_black", M(0, gr_y + 0.06, z_nose + 0.004), flat=True)
        for k in range(4):
            b.add(box(cab_w * (0.50 - k * 0.035), 0.024, 0.02), "chrome", M(0, gr_y - 0.08 + k * 0.09, z_nose + 0.018), flat=True)
        b.add(box(cab_w * 0.88, 0.08, 0.14), "plastic_black", M(0, cab_roof_y - 0.05, z_ws_top + 0.08), flat=True)

    # Cab A-pillars, B-pillars, rear bulkhead wall + rear cab window + sculpted roof
    for sx in (1, -1):
        b.add(sweep([(sx * (cab_hw - 0.04), y_belt, z_ws_bot), (sx * (cab_hw - 0.055), cab_roof_y - 0.04, z_ws_top)], 0.046, 6), "paint", tint=1)
        b.add(box(0.08, cab_roof_y - y_cab_floor + 0.06, 0.20), "paint", M(sx * (cab_hw - 0.04), 0.5 * (cab_roof_y + y_cab_floor - 0.06), z_cab_b + 0.10), flat=True, tint=1)
        b.add(box(0.055, 0.18, 0.38), "paint", M(sx * (cab_hw - 0.025), y_cab_floor - 0.02, z_cab_b + 0.22), flat=True, tint=1)
    b.add(box(cab_w, y_belt - y_cab_floor + 0.14, 0.06), "paint", M(0, 0.5 * (y_belt + y_cab_floor), z_cab_b + 0.03), flat=True, tint=1)
    b.add(box(cab_w, 0.14, 0.06), "paint", M(0, cab_roof_y - 0.07, z_cab_b + 0.03), flat=True, tint=1)
    g.add(box(cab_w * 0.62, cab_roof_y - y_belt - 0.20, 0.020), "glass", M(0, 0.5 * (cab_roof_y + y_belt), z_cab_b + 0.03))

    b.add(hs_subd(loft([rsec(cab_w * 0.96, cab_roof_y - 0.08, cab_roof_y, z_cab_b + 0.02, 0.09),
                        rsec(cab_w * 0.92, cab_roof_y - 0.08, cab_roof_y, z_ws_top + 0.04, 0.09)]), 1, 0.010), "paint", tint=1)
    if deflector:
        def_h = min(0.46, max(0.18, H - cab_roof_y - 0.06))
        b.add(hs_subd(loft([rsec(cab_w * 0.88, cab_roof_y, cab_roof_y + def_h, z_cab_b + 0.08, 0.08),
                            rsec(cab_w * 0.80, cab_roof_y, cab_roof_y + 0.05, z_ws_top + 0.12, 0.06)]), 1, 0.008), "paint", tint=1)
    if beacon:
        b.add(cyl(0.065, 0.075, 0.11, 10), "beacon", M(0, cab_roof_y + 0.055, z_ws_top - 0.14))

    # Front windshield glass + wipers
    ws_grid = [[(wx, y_belt + 0.02, z_ws_bot + 0.01), (wx * 0.96, cab_roof_y - 0.05, z_ws_top + 0.01)]
               for wx in (-cab_hw + 0.06, -cab_hw * 0.3, cab_hw * 0.3, cab_hw - 0.06)]
    g.add(solid_loft(ws_grid, 0.016), "glass")
    for sx in (-0.34, 0.34):
        b.add(box(0.46, 0.016, 0.016), "rubber", M(sx, y_belt + 0.05, z_ws_bot + 0.02, 0, 0, 0.08), flat=True)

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
        dp.add(box(0.024, 0.028, 0.13), "plastic_black", M(sx * (cab_hw + 0.010), y_belt - 0.10, z_dh_b + 0.16), flat=True)
        dp.add(box(0.034, win_h, 0.044), "plastic_black", M(sx * (cab_hw - 0.025), y_belt + win_h * 0.5, z_dh_b + 0.022), flat=True)
        dp.add(box(0.034, 0.044, d_len * 0.82), "plastic_black", M(sx * (cab_hw - 0.025), cab_roof_y - 0.06, d_zc - 0.04), flat=True)
        dh.glass().add(box(0.016, win_h - 0.03, d_len * 0.80), "glass", M(sx * (cab_hw - 0.025), y_belt + win_h * 0.48, d_zc - 0.03))
        # Stepped curb-window glass pane at front of door
        dh.glass().add(box(0.016, 0.16, d_len * 0.36), "glass", M(sx * (cab_hw - 0.025), y_belt - 0.05, z_dh_f - d_len * 0.22))
        # Tucked twin-arm commercial truck mirror assembly within spec width
        mx = sx * mx_outer
        dp.add(sweep([(sx * (cab_hw - 0.01), y_belt + 0.06, z_dh_f - 0.04), (mx, y_belt + 0.10, z_dh_f + 0.04)], 0.011, 6), "steel_dark")
        dp.add(sweep([(sx * (cab_hw - 0.02), cab_roof_y - 0.12, z_dh_f - 0.10), (mx, cab_roof_y - 0.16, z_dh_f + 0.04)], 0.011, 6), "steel_dark")
        dp.add(hs_bevel(box(0.056, 0.26, 0.105), 0.010, 2), "plastic_black", M(mx, y_belt + 0.22, z_dh_f + 0.05))
        dp.add(box(0.012, 0.22, 0.088), "chrome", M(mx, y_belt + 0.22, z_dh_f - 0.004), flat=True)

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


def _add_cargo_barn_doors(B, box_w, y0, y1, z_rear, mat="paint", tint=1):
    """Openable double rear cargo/container barn doors `trunk_l` & `trunk_r` with locking bars."""
    hw = box_w * 0.5 - 0.03
    dh = y1 - y0 - 0.06
    ymid = 0.5 * (y0 + y1)
    for name, sx, ang in (("trunk_l", 1, -1.85), ("trunk_r", -1, 1.85)):
        th = B.add_trunk(name, hinge_pos=(sx * hw, ymid, z_rear), open_axis="y", open_angle=ang, kind="barn")
        tp = th.part()
        dw = hw - 0.02
        xc = sx * (hw * 0.5)
        tp.add(hs_bevel(box(dw, dh, 0.048), 0.006, 2), mat, M(xc, ymid, z_rear), tint=tint)
        tp.add(cyl(0.014, 0.014, dh * 0.88, 8), "galv", M(sx * (hw * 0.22), ymid, z_rear - 0.034))
        tp.add(box(0.10, 0.032, 0.025), "chrome", M(sx * (hw * 0.14), ymid - dh * 0.22, z_rear - 0.042), flat=True)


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

    b, _, _, y_frame, _, _, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, cab_len, L * 0.5 - 0.03, -L * 0.5 + 0.03,
        ax_cfg="4x2", sleeper=sleeper, nose_semi=nose_semi,
        deflector=(btype == "box" and not nose_semi),
    )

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

    if is_tarp:
        side_h = box_h * 0.34
        b.add(box(box_w - 0.04, side_h, 0.045), "paint", M(0, y_bed + side_h * 0.5, z_b1 - 0.022), flat=True, tint=1)
        for sx in (1, -1):
            b.add(box(0.045, side_h, b_len), "paint", M(sx * (box_w * 0.5 - 0.025), y_bed + side_h * 0.5, b_zc), flat=True, tint=1)
            for kz in range(6):
                rz = z_b0 + 0.10 + kz * (b_len - 0.20) / 5
                b.add(box(0.055, side_h + 0.04, 0.04), "steel_dark", M(sx * (box_w * 0.5 - 0.022), y_bed + side_h * 0.5, rz), flat=True)
        tarp_col = "#2f5e42" if "hino" in sp["id"] or "kia" in sp["id"] else "#2b4f78"
        tarp_y0 = y_bed + side_h
        tarp_h = y_top - tarp_y0
        for sx in (1, -1):
            b.add(box(0.038, tarp_h - 0.12, b_len), tarp_col, M(sx * (box_w * 0.5 - 0.022), tarp_y0 + (tarp_h - 0.12) * 0.5, b_zc), flat=True)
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
                n_ribs = max(8, int(b_len / 0.36))
                for kr in range(n_ribs):
                    rz = z_b0 + 0.18 + kr * (b_len - 0.36) / max(1, n_ribs - 1)
                    b.add(box(0.018, box_h - 0.14, 0.032), "alu", M(sx * (box_w * 0.5 + 0.002), y_bed + box_h * 0.5, rz), flat=True)
            for lz in (z_b0 + 0.30, z_b1 - 0.30):
                b.add(box(0.02, 0.032, 0.065), "lens_amber", M(sx * (box_w * 0.5 + 0.004), y_bed + 0.05, lz), flat=True)
        for sx in (1, -1):
            b.add(box(0.07, box_h, 0.06), "galv", M(sx * (box_w * 0.5 - 0.035), y_bed + box_h * 0.5, z_b0 + 0.03), flat=True)
        if is_reefer:
            b.add(hs_subd(box(box_w * 0.68, 0.44, 0.46), 1, 0.03), "#f4f5f7", M(0, y_top - 0.28, z_b1 + 0.22))
            b.add(box(box_w * 0.54, 0.26, 0.03), "plastic_black", M(0, y_top - 0.28, z_b1 + 0.45), flat=True)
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
    for i, tz in enumerate((tr_z0 + 1.25, tr_z0 + 2.55, tr_z0 + 3.85), 1):
        for sx, nm in ((1, "l"), (-1, "r")):
            B.wheel(f"wheel_t{i}{nm}", (sx * wx_r, rw, tz), rw, 0.26, style="heavy", dual=True, side=sx)
    for sx in (1, -1):
        b.add(box(0.11, 0.24, tr_len), "steel_dark", M(sx * (box_w * 0.24), y_frame + 0.14, tr_zc), flat=True)
        b.add(box(0.12, y_frame - 0.22, 0.12), "steel_dark", M(sx * (box_w * 0.30), 0.5 * (y_frame + 0.28), tr_z1 - 2.30), flat=True)
        b.add(box(0.24, 0.04, 0.26), "steel_dark", M(sx * (box_w * 0.30), 0.30, tr_z1 - 2.30), flat=True)
        b.add(box(0.04, 0.14, 4.2), "alu", M(sx * (box_w * 0.45), y_frame - 0.18, 0.5 * (tr_z1 - 2.5 + tr_z0 + 4.4)), flat=True)
    b.add(box(box_w * 0.92, 0.14, 0.10), "steel_dark", M(0, max(0.42, y_frame - 0.20), tr_z0 + 0.04), flat=True)
    for sx in (1, -1):
        b.add(box(0.36, 0.11, 0.04), "lens_red", M(sx * (box_w * 0.36), y_frame - 0.02, tr_z0), flat=True)
    B.plate("R", (0.0, max(0.42, y_frame - 0.20), tr_z0 - 0.015), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

    c_z0, c_z1 = tr_z0 + 0.08, tr_z0 + 12.15
    c_len = c_z1 - c_z0
    c_zc = 0.5 * (c_z0 + c_z1)
    cy0 = y_frame + 0.28
    cy1 = H - 0.02
    ch = cy1 - cy0
    b.add(box(box_w - 0.04, 0.06, c_len), "wood_weathered", M(0, cy0 + 0.03, c_zc), flat=True)
    b.add(box(box_w - 0.04, 0.06, c_len), "paint", M(0, cy1 - 0.03, c_zc), flat=True, tint=1)
    b.add(box(box_w - 0.04, ch, 0.06), "paint", M(0, 0.5 * (cy0 + cy1), c_z1 - 0.03), flat=True, tint=1)
    for sx in (1, -1):
        b.add(box(0.055, ch, c_len), "paint", M(sx * (box_w * 0.5 - 0.028), 0.5 * (cy0 + cy1), c_zc), flat=True, tint=1)
        b.add(box(0.08, ch, 0.08), "paint", M(sx * (box_w * 0.5 - 0.04), 0.5 * (cy0 + cy1), c_z0 + 0.04), flat=True, tint=1)
        for kr in range(28):
            rz = c_z0 + 0.25 + kr * (c_len - 0.50) / 27
            b.add(box(0.024, ch - 0.16, 0.10), "paint", M(sx * (box_w * 0.5 + 0.002), 0.5 * (cy0 + cy1), rz), flat=True, tint=1)
    _add_cargo_barn_doors(B, box_w, cy0 + 0.05, cy1 - 0.05, c_z0 + 0.03, mat="paint", tint=1)


def _build_dump_truck(B, sp):
    """Build 8x4 Howo 4 chân Dump Truck with hinged lifting dump_bed & telescoping 2-stage hydraulic ram."""
    L, Wd, H = sp["dims_m"]
    box_w = Wd * 0.94
    b, _, _, y_frame, _, _, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 2.05, L * 0.5 - 0.03, -L * 0.5 + 0.03,
        ax_cfg="8x4", sleeper=True, nose_semi=False, deflector=False,
    )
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

    # Twin chassis trunnion barrels (`dump_ram`) tucked between frame rails closed, pointing at bed pin when open
    b.add(cyl(0.055, 0.055, Wd * 0.46, 10), "steel_dark", M(0, y_chas_ram, z_chas_ram, 0, 0, pi / 2))
    ram_h = B.pivot("dump_ram", pos=(0.0, y_chas_ram, z_chas_ram),
                    extras={"joint": "special", "label": "Ty ben thủy lực", "openAxis": "x", "openAngle": ang_open - ang_closed})
    rp = ram_h.part()
    for sx in (1, -1):
        rp.add(cyl(0.072, 0.086, barrel_len, 12), "steel_dark",
               M(sx * 0.18, y_chas_ram + 0.5 * barrel_len * cos(ang_closed),
                 z_chas_ram + 0.5 * barrel_len * sin(ang_closed), ang_closed))

    # Dump bed pivot + collinear telescoping chrome piston child (`dump_piston`) bridging directly into barrel
    dh = B.pivot("dump_bed", pos=(0.0, h_bed, z_hinge),
                 extras={"joint": "special", "label": "Nâng ben", "openAxis": "x", "openAngle": open_ang})
    dp = dh.part()
    ph_rod = B.pivot("dump_piston", parent="dump_bed", pos=(0.0, 0.06, d_z_ram),
                     extras={"joint": "special", "label": "Piston ben", "openAxis": "x", "openAngle": (ang_open - ang_closed) - open_ang})
    pp = ph_rod.part()
    for sx in (1, -1):
        pp.add(cyl(0.052, 0.060, piston_len, 12), "chrome",
               M(sx * 0.18, y_bed_ram - 0.5 * piston_len * cos(ang_closed),
                 z_bed_ram - 0.5 * piston_len * sin(ang_closed), ang_closed))
    dp.add(cyl(0.052, 0.052, 0.50, 10), "steel_dark", M(0, y_bed_ram, z_bed_ram, 0, 0, pi / 2))

    # Hollow heavy steel U-ribbed dump body + cab shield canopy + child-pivoted rear dump tailgate
    dp.add(box(box_w - 0.08, 0.08, b_len), "steel_dark", M(0, h_bed + 0.04, b_zc), flat=True)
    dp.add(box(box_w - 0.06, bed_h, 0.07), "paint", M(0, h_bed + bed_h * 0.5, z_b1 - 0.035), flat=True, tint=1)
    dp.add(hs_bevel(box(box_w - 0.04, 0.08, 0.55), 0.012, 2), "paint", M(0, y_top, z_b1 + 0.22, -0.10), tint=1)
    th = B.pivot("trunk", parent="dump_bed", pos=(0.0, bed_h - 0.04, -0.11),
                 extras={"joint": "trunk", "trunkKind": "tailgate", "openAxis": "x", "openAngle": 0.72})
    tp = th.part()
    tp.add(box(box_w - 0.10, bed_h * 0.92, 0.06), "paint", M(0, h_bed + bed_h * 0.48, z_b0 + 0.03), flat=True, tint=1)
    tp.add(box(box_w - 0.08, 0.07, 0.08), "steel_dark", M(0, h_bed + bed_h * 0.92, z_b0 + 0.03), flat=True)
    for sx in (1, -1):
        dp.add(box(0.06, bed_h, b_len), "paint", M(sx * (box_w * 0.5 - 0.04), h_bed + bed_h * 0.5, b_zc), flat=True, tint=1)
        dp.add(box(0.09, 0.08, b_len + 0.04), "paint", M(sx * (box_w * 0.5 - 0.03), y_top - 0.02, b_zc), flat=True, tint=1)
        for kz in range(5):
            rz = z_b0 + 0.20 + kz * (b_len - 0.40) / 4
            dp.add(box(0.09, bed_h, 0.11), "paint", M(sx * (box_w * 0.5 - 0.02), h_bed + bed_h * 0.5, rz), flat=True, tint=1)
    b.add(cyl(0.06, 0.06, box_w * 0.65, 10), "steel_dark", M(0, h_bed, z_hinge, 0, 0, pi / 2))


def _build_mixer_truck(B, sp):
    """Build 6x4 Sinotruk Howo Concrete Mixer Truck (`<= 9.2m` length, flush helix on lathe drum,
    and physically joined rear A-frame roller cradle + charging hopper + chute)."""
    L, Wd, H = sp["dims_m"]
    b, _, _, y_frame, _, zr, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 2.00, L * 0.5 - 0.03, -L * 0.5 + 0.06,
        ax_cfg="6x4", sleeper=True, nose_semi=False, deflector=False,
    )
    z_m1 = z_cab_b - 0.14
    z_m0 = -L * 0.5 + 0.58
    tilt = 0.18
    h_drum = y_frame + 1.18
    z_drum = 0.5 * (z_m1 - 0.25 + z_m0 + 0.35)
    drum_prof = [
        (0.56, -2.68),
        (0.92, -1.80),
        (1.15, -0.68),
        (1.16, 0.52),
        (0.92, 1.65),
        (0.46, 2.52),
        (0.0, 2.68),
    ]
    # Exact world-space rear mouth (-2.68) & roller track (-1.78) positions on drum axis
    wy_mouth = h_drum + 2.68 * sin(tilt)
    wz_mouth = z_drum - 2.68 * cos(tilt)
    wy_ring = h_drum + 1.78 * sin(tilt)
    wz_ring = z_drum - 1.78 * cos(tilt)
    r_ring = _interp_prof(drum_prof, -1.78) + 0.032

    # Subframe rails, front gearbox pedestal + water tank, rear roller A-frame touching drum track ring
    b.add(box(Wd * 0.46, 0.12, z_m1 - z_m0), "steel_dark", M(0, y_frame + 0.08, 0.5 * (z_m1 + z_m0)), flat=True)
    b.add(hs_bevel(box(0.75, 1.05, 0.50), 0.03, 2), "steel_dark", M(0, y_frame + 0.62, z_m1 - 0.26))
    b.add(cyl(0.24, 0.24, 1.28, 12), "alu", M(0, y_frame + 1.50, z_m1 + 0.02, 0, 0, pi / 2))
    for sx in (1, -1):
        b.add(sweep([(sx * 0.42, y_frame + 0.12, wz_ring + 0.72), (sx * 0.46, wy_ring - r_ring * 0.68, wz_ring)], 0.056, 6), "steel_dark")
        b.add(sweep([(sx * 0.42, y_frame + 0.12, wz_mouth - 0.16), (sx * 0.46, wy_ring - r_ring * 0.68, wz_ring)], 0.056, 6), "steel_dark")
        b.add(cyl(0.11, 0.11, 0.12, 10), "steel_dark", M(sx * 0.46, wy_ring - r_ring * 0.70, wz_ring, 0, 0, pi / 2))
    # Rear roller cradle crossbeam + charging hopper collar plugged straight into drum mouth + mounted chute
    b.add(box(1.06, 0.14, 0.16), "steel_dark", M(0, wy_ring - r_ring * 0.78, wz_ring), flat=True)
    for sx in (1, -1):
        b.add(sweep([(sx * 0.44, wy_ring - r_ring * 0.76, wz_ring), (sx * 0.26, wy_mouth - 0.14, wz_mouth - 0.08)], 0.042, 6), "steel_dark")
    b.add(cyl(0.32, 0.22, 0.44, 12), "steel_dark", M(0, wy_mouth + 0.34, wz_mouth - 0.14, -0.22))
    b.add(cyl(0.24, 0.28, 0.36, 12), "steel_dark", M(0, wy_mouth + 0.04, wz_mouth + 0.02, pi / 2 + tilt))
    b.add(hs_bevel(box(0.28, 0.14, 0.78), 0.02, 2), "steel_dark", M(0, wy_mouth - 0.34, wz_mouth - 0.36, -0.58))

    mh = B.pivot("mixer_drum", pos=(0.0, h_drum, z_drum), rot=(tilt, 0.0, 0.0),
                 extras={"joint": "special", "label": "Xoay bồn trộn", "openAxis": "z", "openAngle": 6.283})
    mp = mh.part()
    mp.add(lathe(drum_prof, 20), "paint", M(0, h_drum, z_drum, pi / 2 + tilt), tint=1)
    # Two flush raised spiral stripes seated directly onto the interpolated lathe surface (ZERO gap!)
    n_hel = 32
    for phase in (0.0, pi):
        hel_pts = []
        for k in range(n_hel + 1):
            t = k / n_hel
            zz_loc = -2.56 + t * 4.98
            r_loc = _interp_prof(drum_prof, zz_loc) + 0.015
            ang = phase + t * 3.8 * pi
            lx, ly, lz = r_loc * cos(ang), r_loc * sin(ang), zz_loc
            wy = h_drum + ly * cos(tilt) - lz * sin(tilt)
            wz = z_drum + ly * sin(tilt) + lz * cos(tilt)
            hel_pts.append((lx, wy, wz))
        mp.add(sweep(hel_pts, 0.042, 6), "#d46624")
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
        ax_cfg="4x2", sleeper=False, nose_semi=False, deflector=False, beacon=True,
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

    ch = B.pivot("compactor", pos=(0.0, y_top - 0.06, z_hop_hinge),
                 extras={"joint": "trunk", "trunkKind": "hatch", "openAxis": "x", "openAngle": 0.72})
    cp = ch.part()
    hop_z0 = -L * 0.5 + 0.06
    cp.add(hs_subd(loft([
        rsec(box_w - 0.14, y0 + 0.12, y_top - 0.42, hop_z0, 0.08),
        rsec(box_w - 0.08, y0 - 0.02, y_top - 0.02, z_hop_hinge, 0.08),
    ]), 1, 0.012), "paint", tint=1)
    cp.add(box(box_w * 0.78, 0.22, 0.34), "steel_dark", M(0, y0 + 0.14, hop_z0 + 0.14), flat=True)
    for sx in (1, -1):
        cp.add(box(0.24, 0.04, 0.22), "steel_dark", M(sx * (box_w * 0.36), y0 - 0.04, hop_z0 + 0.14), flat=True)
        cp.add(cyl(0.018, 0.018, 0.75, 8), "chrome", M(sx * (box_w * 0.45), y0 + 0.52, hop_z0 + 0.08))


def _build_crane_truck(B, sp):
    """Build Hyundai / Hino Knuckle-Boom Crane Truck reaching ~3.23m height with articulated
    telescoping outer jib (`crane_jib`) and gravity-plumb vertical hook (`crane_hook`).
    """
    L, Wd, H = sp["dims_m"]
    box_w = Wd * 0.94
    b, _, _, y_frame, _, _, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 1.85, L * 0.5 - 0.03, -L * 0.5 + 0.03,
        ax_cfg="4x2", sleeper=False, nose_semi=False, deflector=False, beacon=True,
    )
    z_crane = z_cab_b - 0.48
    z_b1 = z_crane - 0.45
    z_b0 = -L * 0.5 + 0.06
    b_len = z_b1 - z_b0
    b_zc = 0.5 * (z_b0 + z_b1)
    y_bed = y_frame + 0.18
    side_h = 0.46

    for sx in (1, -1):
        b.add(box(0.20, 0.52, 0.22), "steel_dark", M(sx * (box_w * 0.44), y_frame - 0.10, z_crane), flat=True)
        b.add(box(0.24, 0.06, 0.24), "sign_yellow", M(sx * (box_w * 0.44), y_frame - 0.36, z_crane), flat=True)
    b.add(box(box_w - 0.04, 0.07, b_len), "steel_dark", M(0, y_bed, b_zc), flat=True)
    for k in range(5):
        px = (-0.36 + k * 0.18) * (box_w - 0.08)
        b.add(box((box_w - 0.12) * 0.16, 0.022, b_len - 0.08), "wood_weathered", M(px, y_bed + 0.045, b_zc), flat=True)
    for sx in (1, -1):
        b.add(box(0.05, side_h, b_len), "paint", M(sx * (box_w * 0.5 - 0.025), y_bed + side_h * 0.5 + 0.03, b_zc), flat=True, tint=1)
    b.add(box(box_w - 0.04, side_h, 0.05), "paint", M(0, y_bed + side_h * 0.5 + 0.03, z_b1 - 0.025), flat=True, tint=1)
    b.add(box(box_w - 0.04, side_h, 0.05), "paint", M(0, y_bed + side_h * 0.5 + 0.03, z_b0 + 0.025), flat=True, tint=1)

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
