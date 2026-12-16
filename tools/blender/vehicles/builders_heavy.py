"""Builders for Pack 14 (veh_14_heavy_bus_truck): all 27 buses, coaches, box/reefer/tarpaulin
trucks, 40ft container tractor-trailers, 8x4 dump trucks, concrete mixers, garbage compactors,
and knuckle-boom crane trucks.
"""
from __future__ import annotations

from math import cos, pi, sin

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


def _arch_well(b, Wd, rw, wz, ar, h0, depth=0.38, n=10):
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


def _add_side_wall_segments(b, sx, x_wall, y_lo, y_hi, z_start, z_end, holes, mat="paint", tint=1):
    """Build longitudinal exterior wall segments skipping horizontal `holes` [(z0, z1, arch_r, arch_cy), ...]."""
    pts = sorted(holes, key=lambda h: h[0])
    cur_z = z_start
    thick = 0.055
    for h_z0, h_z1, arch_r, arch_cy in pts:
        hz0 = max(z_start, h_z0)
        hz1 = min(z_end, h_z1)
        if hz0 > cur_z + 0.04:
            seg_l = hz0 - cur_z
            b.add(box(thick, y_hi - y_lo, seg_l), mat, M(x_wall, 0.5 * (y_lo + y_hi), 0.5 * (cur_z + hz0)), flat=True, tint=tint)
        if arch_r > 0 and hz1 > hz0 + 0.04:
            # Upper spandrel above semicircular wheel arch
            y_arch_top = min(y_hi - 0.05, arch_cy + arch_r)
            if y_hi > y_arch_top + 0.04:
                b.add(box(thick, y_hi - y_arch_top, hz1 - hz0), mat, M(x_wall, 0.5 * (y_arch_top + y_hi), 0.5 * (hz0 + hz1)), flat=True, tint=tint)
        cur_z = max(cur_z, hz1)
    if z_end > cur_z + 0.04:
        b.add(box(thick, y_hi - y_lo, z_end - cur_z), mat, M(x_wall, 0.5 * (y_lo + y_hi), 0.5 * (cur_z + z_end)), flat=True, tint=tint)


def _add_bus_door(B, name, x_side, y_bot, y_top, z0, z1, tinted=True):
    """Openable right-side (-X) bus door hinged at rear edge `z0`, swinging outward (`open_angle=-1.45`)."""
    dw = z1 - z0
    dh = y_top - y_bot
    ymid = 0.5 * (y_bot + y_top)
    zc = 0.5 * (z0 + z1)
    piv = B.add_hinged_door(name, hinge_pos=(x_side, ymid, z0), open_axis="y", open_angle=-1.45)
    dp = piv.part()
    # Door outer perimeter frame + center bi-fold mullion + lower kick plate + interior grab bar
    dp.add(box(0.046, 0.22, dw - 0.02), "paint" if tinted else "plastic_black", M(x_side, y_bot + 0.11, zc), flat=True, tint=1 if tinted else 0)
    dp.add(box(0.046, 0.10, dw - 0.02), "plastic_black", M(x_side, y_top - 0.05, zc), flat=True)
    for pz in (z0 + 0.035, zc, z1 - 0.035):
        dp.add(box(0.046, dh - 0.04, 0.055), "plastic_black", M(x_side, ymid, pz), flat=True)
    dp.add(box(0.020, 0.03, dw * 0.65), "chrome", M(x_side + 0.04, ymid - 0.10, zc), flat=True)
    # Twin upper & lower clear glass panes inside door leaf
    gh = dh - 0.36
    for gz in (z0 + dw * 0.26, z0 + dw * 0.74):
        piv.glass().add(box(0.018, gh, dw * 0.40), "glass", M(x_side, y_bot + 0.23 + gh * 0.5, gz))


def _brand_bus_fascia(b, vid, st, Wd, h0, y_belt, y_roof, H, z_f, z_r):
    """Add brand-distinctive front/rear grilles, V-DRL, lamps, wipers, destination LED & bumpers."""
    is_ev = bool(st.get("ev") or st.get("v_drl"))
    is_coach = bool(st.get("coach"))
    is_nose = bool(st.get("nose_cab"))
    zf_face = z_f + (0.01 if is_nose else 0.02)
    zr_face = z_r - 0.02

    # Molded front & rear bumpers + license plates
    b.add(hs_bevel(box(Wd * 0.94, 0.22, 0.14), 0.025, 2), "paint" if is_ev else "plastic_black", M(0, h0 + 0.12, zf_face - 0.02), tint=1 if is_ev else 0)
    b.add(hs_bevel(box(Wd * 0.94, 0.22, 0.14), 0.025, 2), "paint" if is_ev else "plastic_black", M(0, h0 + 0.13, zr_face + 0.02), tint=1 if is_ev else 0)
    b.add(box(0.54, 0.126, 0.016), "plastic_black", M(0, h0 + 0.12, zf_face + 0.044), flat=True)
    b.add(box(0.35, 0.180, 0.016), "plastic_black", M(0, h0 + 0.15, zr_face - 0.044), flat=True)

    # Front headlamps & amber indicators
    lamp_y = h0 + 0.38 if is_nose else h0 + 0.36
    for sx in (1, -1):
        b.add(hs_bevel(box(0.30, 0.12, 0.05), 0.012, 2), "glass_lamp", M(sx * (Wd * 0.35), lamp_y, zf_face + 0.01))
        b.add(box(0.09, 0.10, 0.04), "lens_amber", M(sx * (Wd * 0.43), lamp_y, zf_face - 0.005), flat=True)
        b.add(hs_bevel(box(0.28, 0.15, 0.05), 0.012, 2), "lens_red", M(sx * (Wd * 0.36), h0 + 0.48, zr_face - 0.01))
        b.add(box(0.09, 0.10, 0.04), "lens_amber", M(sx * (Wd * 0.43), h0 + 0.60, zr_face), flat=True)

    if is_ev:
        # VinBus signature black mask + chrome V-wing + glowing V-DRL + teal accent + rear V logo
        b.add(box(Wd * 0.88, 0.34, 0.03), "plastic_black", M(0, h0 + 0.56, zf_face), flat=True)
        for sx in (1, -1):
            b.add(sweep([(0.0, h0 + 0.46, zf_face + 0.025), (sx * Wd * 0.38, h0 + 0.58, zf_face + 0.006)], 0.014, 6), "chrome")
            b.add(sweep([(0.0, h0 + 0.44, zf_face + 0.022), (sx * Wd * 0.38, h0 + 0.56, zf_face + 0.005)], 0.009, 6), "led_drl")
            b.add(sweep([(0.0, h0 + 0.62, zr_face - 0.02), (sx * 0.18, h0 + 0.72, zr_face - 0.01)], 0.012, 6), "chrome")
            b.add(box(0.04, 0.24, 0.03), "lens_red", M(sx * (Wd * 0.43), h0 + 0.72, zr_face - 0.01), flat=True)
        # Destination LED header
        b.add(hs_bevel(box(Wd * 0.74, 0.24, 0.05), 0.010, 2), "plastic_black", M(0, y_roof - 0.06, zf_face - 0.03))
        b.add(box(Wd * 0.62, 0.16, 0.03), "#ffb347", M(0, y_roof - 0.06, zf_face - 0.012), flat=True)
    elif "mercedes" in vid:
        # Mercedes-Benz OH classic wide horizontal grille + 3-pointed star ring
        b.add(box(Wd * 0.56, 0.26, 0.03), "plastic_black", M(0, h0 + 0.48, zf_face), flat=True)
        for k in range(3):
            b.add(box(Wd * 0.52, 0.02, 0.018), "chrome", M(0, h0 + 0.40 + k * 0.075, zf_face + 0.016), flat=True)
        b.add(cyl(0.09, 0.09, 0.02, 16), "chrome", M(0, h0 + 0.52, zf_face + 0.02, pi / 2))
    elif "hyundai" in vid:
        # Hyundai Universe sweeping chrome wing & black cowl mask
        b.add(box(Wd * 0.84, 0.28, 0.03), "plastic_black", M(0, h0 + 0.50, zf_face), flat=True)
        for sx in (1, -1):
            b.add(sweep([(0.0, h0 + 0.54, zf_face + 0.02), (sx * Wd * 0.36, h0 + 0.46, zf_face + 0.008)], 0.018, 6), "chrome")
    else:
        # Thaco / Hino / Isuzu / Iveco crisp multi-slat grille + destination LED header
        b.add(box(Wd * 0.62, 0.24, 0.03), "plastic_black", M(0, h0 + 0.44, zf_face), flat=True)
        for k in range(3):
            b.add(box(Wd * 0.56, 0.018, 0.018), "chrome", M(0, h0 + 0.37 + k * 0.065, zf_face + 0.016), flat=True)
        if not is_nose:
            b.add(hs_bevel(box(Wd * 0.68, 0.22, 0.05), 0.010, 2), "plastic_black", M(0, y_roof - 0.06, zf_face - 0.03))
            b.add(box(Wd * 0.54, 0.14, 0.03), "#ffb347", M(0, y_roof - 0.06, zf_face - 0.012), flat=True)

    if is_coach:
        # Rear engine cooling louvers & twin chrome exhaust tips
        for k in range(5):
            b.add(box(Wd * 0.54, 0.022, 0.02), "steel_dark", M(0, h0 + 0.40 + k * 0.075, zr_face - 0.005), flat=True)
        for sx in (1, -1):
            b.add(cyl(0.04, 0.04, 0.14, 10), "chrome", M(sx * 0.65, h0 + 0.08, zr_face - 0.04, pi / 2))

    # Front windshield wipers & long-arm bus side mirrors
    for sx in (-0.42, 0.42):
        b.add(box(0.58, 0.018, 0.018), "rubber", M(sx, y_belt + 0.06, zf_face + 0.01, 0, 0, 0.08), flat=True)
    m_z = z_f + 0.04 if not is_nose else z_f - 0.55
    for sx in (1, -1):
        b.add(sweep([(sx * Wd * 0.49, y_roof - 0.14, m_z - 0.12), (sx * (Wd * 0.5 + 0.12), y_roof - 0.12, m_z + 0.08)], 0.014, 6), "steel_dark")
        b.add(hs_bevel(box(0.095, 0.28, 0.060), 0.012, 2), "plastic_black", M(sx * (Wd * 0.5 + 0.12), y_roof - 0.24, m_z + 0.09))
        b.add(box(0.075, 0.22, 0.012), "chrome", M(sx * (Wd * 0.5 + 0.12), y_roof - 0.24, m_z + 0.056), flat=True)


def _build_bus(B, sp):
    """Build all 11 City Buses, Electric VinBuses, High-Deck Coaches & Iveco Daily Minibus."""
    vid = sp["id"]
    st = sp.get("style", {})
    L, Wd, H = sp["dims_m"]
    wb = sp["wheelbase_m"]
    rw = sp["wheel_r"]
    doors = tuple(st.get("doors") or ())
    is_ev = bool(st.get("ev") or st.get("v_drl"))
    is_coach = bool(st.get("coach"))
    is_nose = bool(st.get("nose_cab"))
    has_ac = bool(st.get("ac_pod") or is_coach)

    h0 = max(0.28, rw * 0.62)
    ar = rw + 0.095
    zf = L * 0.5 - (0.98 if is_nose else max(0.90, 0.21 * L))
    zr = zf - wb

    y_floor = max(2 * rw + 0.08, h0 + 0.68) if is_coach else h0 + 0.38
    y_belt = y_floor + (0.64 if is_coach else 0.54)
    y_roof_cap = H - (0.24 if has_ac else 0.10)
    y_roof = y_roof_cap - 0.22

    # Wheels: steerable front single tires, heavy dual rear tires
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (Wd * 0.5 - 0.19), rw, zf), rw, 0.29, steer=True, style="heavy", side=sx)
        B.wheel("wheel_r" + nm, (sx * (Wd * 0.5 - 0.28), rw, zr), rw, 0.29, style="heavy", dual=True, side=sx)

    b = B.part("body", ground=True)
    g = B.part("glass")
    intr = B.part("interior")

    z_front = L * 0.5 - 0.03
    z_rear = -L * 0.5 + 0.03
    z_cab_nose = zf + 0.14 if is_nose else z_front

    # Undercarriage pan + wheelhouse wells + rubber flare lips
    b.add(box(Wd * 0.88, 0.07, L * 0.94), "steel_dark", M(0, h0 + 0.035, 0), flat=True)
    for wz in (zf, zr):
        _arch_well(b, Wd, rw, wz, ar, h0, depth=0.38)
        for sx in (1, -1):
            arch_pts = [(sx * (Wd * 0.5 + 0.005), max(h0 + 0.015, rw + sin(a) * ar), wz + cos(a) * ar)
                        for a in [0.15 + (pi - 0.30) * k / 8 for k in range(9)]]
            b.add(sweep(arch_pts, 0.034, 6), "plastic_black")

    # Determine door X/Z spans on right side (-X) strictly clear of front/rear wheel arches
    door_specs = []
    if "door_f" in doors:
        dw = 0.82 if L < 7.0 else 0.94
        if not is_nose and z_front - (zf + ar) >= dw + 0.32:
            dzc = 0.5 * ((zf + ar + 0.06) + (z_front - 0.22))
        else:
            dzc = zf - ar - 0.08 - dw * 0.5
        door_specs.append(("door_f", dzc - dw * 0.5, dzc + dw * 0.5))
    if "door_m" in doors:
        dw_m = 1.08
        dzc_m = max(zr + ar + 0.20 + dw_m * 0.5, min(zf - ar - 0.20 - dw_m * 0.5, 0.05))
        door_specs.append(("door_m", dzc_m - dw_m * 0.5, dzc_m + dw_m * 0.5))

    # Build left (+X) & right (-X) outer body skirts with REAL door & wheelhouse openings
    holes_l = [(zr - ar, zr + ar, ar, rw), (zf - ar, zf + ar, ar, rw)]
    holes_r = list(holes_l) + [(z0, z1, 0.0, 0.0) for _, z0, z1 in door_specs]
    _add_side_wall_segments(b, 1, Wd * 0.5 - 0.028, h0, y_belt, z_rear + 0.06, z_cab_nose - 0.06, holes_l)
    _add_side_wall_segments(b, -1, -(Wd * 0.5 - 0.028), h0, y_belt, z_rear + 0.06, z_cab_nose - 0.06, holes_r)

    # Door stepwells + openable doors (`door_f`, `door_m`)
    y_door_top = y_roof - 0.04
    for dname, z0, z1 in door_specs:
        # Non-slip recessed entry step treads
        b.add(box(0.32, 0.04, z1 - z0), "steel_dark", M(-(Wd * 0.5 - 0.18), h0 + 0.06, 0.5 * (z0 + z1)), flat=True)
        b.add(box(0.24, 0.04, z1 - z0), "steel_dark", M(-(Wd * 0.5 - 0.30), 0.5 * (h0 + y_floor), 0.5 * (z0 + z1)), flat=True)
        _add_bus_door(B, dname, -(Wd * 0.5 - 0.025), h0 + 0.05, y_door_top, z0, z1, tinted=not is_ev)

    # Coach underfloor luggage compartment seams + latches along skirts
    if is_coach:
        for sx in (1, -1):
            for kz in range(3):
                lz = zr + ar + 0.35 + kz * (zf - zr - 2 * ar - 0.70) / 2.0
                if lz < zf - ar - 0.25:
                    b.add(box(0.015, 0.015, 0.90), "steel_dark", M(sx * (Wd * 0.5 + 0.002), h0 + 0.52, lz), flat=True)
                    b.add(box(0.020, 0.032, 0.09), "chrome", M(sx * (Wd * 0.5 + 0.005), h0 + 0.20, lz), flat=True)

    # Semi-bonnet Iveco Daily minibus nose hood vs flat-front bus fascia
    if is_nose:
        nose_secs = [
            rsec(Wd * 0.84, h0 + 0.08, y_belt - 0.22, z_front - 0.02, 0.14),
            rsec(Wd * 0.94, h0 + 0.04, y_belt - 0.06, z_cab_nose + 0.25, 0.16),
            rsec(Wd * 0.98, h0, y_belt + 0.02, z_cab_nose - 0.10, 0.16),
        ]
        b.add(hs_subd(loft(nose_secs), 1, 0.012), "paint", tint=1)
        b.add(box(Wd * 0.94, y_belt - h0, 0.14), "paint", M(0, 0.5 * (h0 + y_belt), z_rear + 0.07), flat=True, tint=1)
        z_ws_bot = z_cab_nose - 0.08
        z_ws_top = z_cab_nose - 0.38
    else:
        # Front & rear full lower fascia shells
        b.add(hs_subd(loft([rsec(Wd * 0.92, h0 + 0.06, y_belt + 0.02, z_front, 0.16),
                            rsec(Wd, h0, y_belt + 0.02, z_front - 0.16, 0.16)]), 1, 0.012), "paint", tint=1)
        b.add(hs_subd(loft([rsec(Wd * 0.94, h0 + 0.08, y_belt + 0.02, z_rear, 0.16),
                            rsec(Wd, h0, y_belt + 0.02, z_rear + 0.16, 0.16)]), 1, 0.012), "paint", tint=1)
        z_ws_bot = z_front - 0.04
        z_ws_top = z_front - 0.16

    # Corner A/D pillars + upper window cantrails + crisp side window mullions
    for sx in (1, -1):
        # Front A-pillar + rear D-pillar
        b.add(sweep([(sx * (Wd * 0.46), y_belt, z_ws_bot - 0.04), (sx * (Wd * 0.45), y_roof + 0.04, z_ws_top)], 0.055, 6), "paint", tint=1)
        b.add(box(0.11, y_roof - y_belt + 0.06, 0.16), "paint", M(sx * (Wd * 0.46), 0.5 * (y_belt + y_roof), z_rear + 0.08), flat=True, tint=1)
        # Upper cantrail rail above windows/doors
        b.add(box(0.09, 0.14, z_ws_top - z_rear - 0.06), "paint", M(sx * (Wd * 0.47), y_roof + 0.03, 0.5 * (z_ws_top + z_rear)), flat=True, tint=1)

    # Panoramic translucent side glass (skipping door apertures on -X!) + mullions
    win_h = y_roof - y_belt - 0.04
    win_yc = 0.5 * (y_belt + y_roof)
    # Left (+X) continuous panoramic window strip + vertical black mullions
    g.add(box(0.020, win_h, (z_ws_top - 0.04) - (z_rear + 0.14)), "glass", M(Wd * 0.5 - 0.025, win_yc, 0.5 * (z_ws_top + z_rear)))
    n_bays = max(4, int(round(L / 1.55)))
    for k in range(1, n_bays):
        mz = z_rear + 0.16 + k * ((z_ws_top - z_rear - 0.30) / n_bays)
        b.add(box(0.044, win_h + 0.04, 0.065), "plastic_black", M(Wd * 0.5 - 0.015, win_yc, mz), flat=True)
        # On right side (-X), only add mullion if outside door apertures
        if not any(z0 - 0.06 <= mz <= z1 + 0.06 for _, z0, z1 in door_specs):
            b.add(box(0.044, win_h + 0.04, 0.065), "plastic_black", M(-(Wd * 0.5 - 0.015), win_yc, mz), flat=True)

    # Right (-X) window segments between door openings
    cur_z = z_rear + 0.14
    for _, z0, z1 in sorted(door_specs, key=lambda d: d[1]):
        if z0 > cur_z + 0.08:
            g.add(box(0.020, win_h, z0 - cur_z), "glass", M(-(Wd * 0.5 - 0.025), win_yc, 0.5 * (cur_z + z0)))
        cur_z = max(cur_z, z1)
    if z_ws_top - 0.04 > cur_z + 0.08:
        g.add(box(0.020, win_h, (z_ws_top - 0.04) - cur_z), "glass", M(-(Wd * 0.5 - 0.025), win_yc, 0.5 * (cur_z + z_ws_top - 0.04)))

    # Front curved windshield + rear window glass
    ws_grid = [[(wx, y_belt + 0.03, z_ws_bot + 0.02 - 0.015 * wx * wx), (wx * 0.96, y_roof - 0.02, z_ws_top + 0.02 - 0.015 * wx * wx)]
               for wx in (-Wd * 0.42, -Wd * 0.14, Wd * 0.14, Wd * 0.42)]
    g.add(solid_loft(ws_grid, 0.018), "glass")
    g.add(box(Wd * 0.80, win_h - 0.08, 0.022), "glass", M(0, win_yc + 0.03, z_rear + 0.02))

    # Sculpted rounded roof shell + VinBus teal accent bands / AC pod
    roof_secs = [
        rsec(Wd * 0.92, y_roof, y_roof_cap - 0.08, z_rear, 0.14),
        rsec(Wd * 0.98, y_roof, y_roof_cap, z_rear + 0.35, 0.16),
        rsec(Wd * 0.98, y_roof, y_roof_cap + 0.02, 0.0, 0.16),
        rsec(Wd * 0.98, y_roof, y_roof_cap, z_ws_top - 0.15, 0.16),
        rsec(Wd * 0.90, y_roof, y_roof_cap - 0.10, z_ws_top + 0.14, 0.14),
    ]
    b.add(hs_subd(loft(roof_secs), 1, 0.014), "paint", tint=1)

    if is_ev:
        # VinBus cyan accent stripes + dark window-mask belt
        for sx in (1, -1):
            b.add(box(0.016, 0.055, L * 0.55), "#00a89c", M(sx * (Wd * 0.48), y_roof + 0.01, -L * 0.12), flat=True)
    else:
        # Crisp white/silver livery waist stripe
        for sx in (1, -1):
            _add_side_wall_segments(b, sx, sx * (Wd * 0.5 - 0.008), y_belt - 0.24, y_belt - 0.10, z_rear + 0.15, z_cab_nose - 0.15,
                                    holes_r if sx < 0 else holes_l, mat="#f2f0e8", tint=0)

    # Rooftop Denso AC pod / VinBus EV battery pod (top = H)
    if has_ac:
        pod_h = H - y_roof_cap
        pod_l = min(L * 0.44, 3.6)
        b.add(hs_subd(box(Wd * 0.60, pod_h, pod_l), 1, 0.03), "paint" if is_ev else "#dcdfe4", M(0, y_roof_cap + pod_h * 0.48, -L * 0.06), tint=1 if is_ev else 0)
        for k in range(3):
            b.add(box(Wd * 0.42, 0.025, 0.22), "steel_dark", M(0, H - 0.012, -L * 0.06 - 0.55 + k * 0.55), flat=True)

    # Brand front/rear fascia, lamps, mirrors & plates
    _brand_bus_fascia(b, vid, st, Wd, h0, y_belt, y_roof, H, z_cab_nose if is_nose else z_front, z_rear)
    B.plate("F", (0.0, h0 + 0.12, (z_cab_nose if is_nose else z_front) + 0.056), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))
    B.plate("R", (0.0, h0 + 0.15, z_rear - 0.056), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

    # Full hollow interior: cabin floor, wheel-arch covers, cockpit dash, driver seat, 2x2 passenger rows, grab rails
    intr.add(box(Wd - 0.14, 0.055, L - 0.36), "carpet", M(0, y_floor - 0.025, 0), flat=True)
    sx_d = Wd * 0.28
    seat_y = y_floor + CAR["seat_h"]
    seat_z = zf - 0.32 if is_nose else z_front - 1.15
    intr.add(hs_bevel(box(0.48, 0.11, 0.46), 0.02, 2), "vinyl", M(sx_d, seat_y - 0.05, seat_z - 0.04))
    intr.add(hs_bevel(box(0.46, 0.62, 0.10), 0.02, 2), "vinyl", M(sx_d, seat_y + 0.28, seat_z - 0.28, -0.12))
    # Cockpit dashboard & driver partition wall
    wc = CAR["wheel_c"]
    intr.add(hs_bevel(box(Wd * 0.84, 0.44, 0.38), 0.02, 2), "plastic_black", M(0, y_floor + 0.36, seat_z + wc[2] + 0.32))
    intr.add(box(0.76, 0.86, 0.04), "steel_dark", M(sx_d - 0.05, y_floor + 0.45, seat_z - 0.44), flat=True)
    B.anchors["seat"] = (sx_d, seat_y, seat_z)
    _add_steering_wheel(B, (sx_d + wc[0], seat_y + wc[1], seat_z + wc[2]), tilt=-0.62, r=0.20)

    # 2x2 passenger rows (clear of low-floor wheel arches) + calibrated seat2, seat3, seat4 anchors
    row_z0 = min(seat_z - 1.20, zf - ar - 0.28) if not is_coach else (seat_z - 1.45)
    row_z1 = (zr + ar + 0.28) if not is_coach else (z_rear + 0.85)
    if row_z0 - row_z1 < 1.2:
        row_z0 = seat_z - 1.10
        row_z1 = z_rear + 0.95
    n_rows = max(3, int((row_z0 - row_z1) / 0.92))
    row_col = "#7a2c2c" if is_coach else "#265a8c"
    row_x = Wd * 0.26
    row_y = y_floor + CAR["seat_h"]
    row_zs = [row_z0 - k * (row_z0 - row_z1) / max(1, n_rows - 1) for k in range(n_rows)]
    for rz in row_zs:
        for sx in (1, -1):
            intr.add(box(0.76, 0.11, 0.42), row_col, M(sx * row_x, row_y - 0.05, rz), flat=True)
            intr.add(box(0.74, 0.56, 0.09), row_col, M(sx * row_x, row_y + 0.25, rz - 0.20, -0.10), flat=True)
            if is_coach and "mobihome" in vid:
                # Upper sleeper berth tier
                intr.add(box(0.72, 0.09, 0.54), row_col, M(sx * row_x, row_y + 0.78, rz - 0.04), flat=True)
    # Grab stanchions & overhead handrails
    for sx in (1, -1):
        intr.add(cyl(0.015, 0.015, L * 0.65, 8), "#e8b824" if is_ev else "alu", M(sx * 0.48, y_roof - 0.28, -0.25, pi / 2, 0, 0))
        for rz in (row_zs[0], row_zs[-1]):
            intr.add(cyl(0.015, 0.015, y_roof - y_floor - 0.28, 6), "#e8b824" if is_ev else "alu", M(sx * 0.48, 0.5 * (y_roof + y_floor) - 0.14, rz + 0.22))

    # Calibrated passenger seat anchors inside rows 1 & 2
    B.anchors["seat2"] = (-row_x, row_y, row_zs[0])
    B.anchors["seat3"] = (row_x, row_y, row_zs[min(1, len(row_zs) - 1)])
    B.anchors["seat4"] = (-row_x, row_y, row_zs[min(2, len(row_zs) - 1)])


def _build_truck_cab_and_chassis(B, sp, cab_len, z_front, z_rear, ax_cfg="4x2", sleeper=False, nose_semi=False, deflector=False, beacon=False, skip_rear_plate=False):
    """Build detailed hollow forward-control truck cab (openable door_fl/door_fr, interior, steering,
    brand grille) + exposed ladder frame + axle wheels + rear lights + front/rear license plates."""
    vid = sp["id"]
    st = sp.get("style", {})
    L, Wd, H = sp["dims_m"]
    wb = sp["wheelbase_m"]
    rw = sp["wheel_r"]

    zf = z_front - (0.98 if nose_semi else max(0.75, cab_len * 0.46))
    zr = zf - wb

    # Wheels according to drivetrain (`4x2`, `6x4`, `8x4`)
    wx_f = Wd * 0.5 - 0.18
    wx_r = Wd * 0.5 - 0.26
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * wx_f, rw, zf), rw, 0.26, steer=True, style="heavy", side=sx)
    if ax_cfg == "8x4":
        for sx, nm in ((1, "l"), (-1, "r")):
            B.wheel("wheel_f2" + nm, (sx * wx_f, rw, zf - 1.38), rw, 0.26, steer=True, style="heavy", side=sx)
    if ax_cfg in ("6x4", "8x4"):
        for sx, nm in ((1, "l"), (-1, "r")):
            B.wheel("wheel_r" + nm, (sx * wx_r, rw, zr + 0.68), rw, 0.27, style="heavy", dual=True, side=sx)
            B.wheel("wheel_r2" + nm, (sx * wx_r, rw, zr - 0.68), rw, 0.27, style="heavy", dual=True, side=sx)
    else:
        for sx, nm in ((1, "l"), (-1, "r")):
            B.wheel("wheel_r" + nm, (sx * wx_r, rw, zr), rw, 0.27, style="heavy", dual=True, side=sx)

    b = B.part("body", ground=True)
    g = B.part("glass")
    intr = B.part("interior")

    # Cab vertical & horizontal envelope
    cab_w = Wd * 0.94
    cab_hw = cab_w * 0.5
    z_cab_b = z_front - cab_len
    y_frame = max(2 * rw - 0.04, 0.64)
    y_cab_floor = max(2 * rw + 0.05, y_frame + 0.12)
    y_belt = y_cab_floor + 0.60
    cab_roof_y = min(H - (0.36 if deflector else 0.08), y_cab_floor + (1.72 if sleeper else 1.44))
    if "howo_container40" in vid:
        cab_roof_y = H - 0.42  # Tall Sitrak sleeper cab below 40ft container top (3.88m)
    cab_roof_y = max(cab_roof_y, y_cab_floor + 0.44 + 0.92)

    # Exposed steel ladder frame rails + crossmembers + fuel tank + battery box + spare wheel + rear tailbar
    rail_x = Wd * 0.22
    rail_len = (z_front - 0.12) - (z_rear + 0.06)
    rail_zc = 0.5 * (z_front - 0.12 + z_rear + 0.06)
    for sx in (1, -1):
        b.add(box(0.085, 0.18, rail_len), "steel_dark", M(sx * rail_x, y_frame - 0.06, rail_zc), flat=True)
        # Rear mudguards & mudflaps
        b.add(box(0.56, 0.04, 0.52), "rubber", M(sx * wx_r, rw + rw + 0.06, zr), flat=True)
        b.add(box(0.54, 0.34, 0.025), "rubber", M(sx * wx_r, rw * 0.55, zr - rw - 0.22), flat=True)
    # Fuel tank (+X) & air/battery box (-X) mounted on chassis rails
    tank_z = 0.5 * (zf + zr)
    b.add(hs_bevel(box(0.36, 0.36, 0.92), 0.04, 2), "alu", M(rail_x + 0.24, y_frame - 0.12, tank_z))
    b.add(hs_bevel(box(0.32, 0.32, 0.62), 0.03, 2), "steel_dark", M(-(rail_x + 0.22), y_frame - 0.12, tank_z))
    # Rear differential axle + propshaft
    b.add(cyl(0.042, 0.042, zf - zr, 8), "steel_dark", M(0, rw + 0.08, 0.5 * (zf + zr), pi / 2))
    b.add(cyl(0.065, 0.065, Wd * 0.72, 10), "steel_dark", M(0, rw, zr, 0, 0, pi / 2))
    b.add(sphere(0.15, 10, 6), "steel_dark", M(0, rw, zr))
    # Rear underrun bar + lamp clusters + rear plate
    if not skip_rear_plate:
        b.add(box(Wd * 0.86, 0.12, 0.08), "steel_dark", M(0, max(0.38, y_frame - 0.22), z_rear + 0.06), flat=True)
        for sx in (1, -1):
            b.add(box(0.34, 0.11, 0.05), "plastic_black", M(sx * (Wd * 0.34), max(0.46, y_frame - 0.12), z_rear + 0.03), flat=True)
            b.add(box(0.18, 0.085, 0.025), "lens_red", M(sx * (Wd * 0.38), max(0.46, y_frame - 0.12), z_rear + 0.005), flat=True)
            b.add(box(0.09, 0.085, 0.025), "lens_amber", M(sx * (Wd * 0.26), max(0.46, y_frame - 0.12), z_rear + 0.005), flat=True)
        b.add(box(0.35, 0.180, 0.016), "plastic_black", M(0, max(0.44, y_frame - 0.14), z_rear + 0.016), flat=True)
        B.plate("R", (0.0, max(0.44, y_frame - 0.14), z_rear + 0.004), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

    # Forward-control cab front fascia + sloped windshield + hollow rear cab wall + cab roof
    z_nose = z_front
    z_ws_bot = z_front - (0.36 if nose_semi else 0.10)
    z_ws_top = z_ws_bot - (0.34 if nose_semi else 0.24)
    # Lower cab front mask
    nose_secs = [
        rsec(cab_w * 0.92, y_cab_floor - 0.12, y_belt - (0.14 if nose_semi else 0.02), z_nose - 0.02, 0.10),
        rsec(cab_w, y_cab_floor - 0.10, y_belt + 0.02, z_ws_bot, 0.12),
    ]
    b.add(hs_subd(loft(nose_secs), 1, 0.010), "paint", tint=1)
    # Cab bumper + front plate + headlamps + brand grille
    bmp_y = y_cab_floor - 0.14
    b.add(hs_bevel(box(cab_w * 0.98, 0.24, 0.14), 0.025, 2), "steel_dark" if ("howo" in vid or "sinotruk" in vid) else "paint", M(0, bmp_y, z_nose - 0.02), tint=0 if ("howo" in vid or "sinotruk" in vid) else 1)
    b.add(box(0.54, 0.126, 0.016), "plastic_black", M(0, bmp_y, z_nose + 0.050), flat=True)
    B.plate("F", (0.0, bmp_y, z_nose + 0.062), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))
    for sx in (1, -1):
        b.add(hs_bevel(box(0.24, 0.12, 0.04), 0.01, 2), "glass_lamp", M(sx * (cab_hw * 0.72), y_cab_floor + 0.06, z_nose))
        b.add(box(0.08, 0.10, 0.03), "lens_amber", M(sx * (cab_hw * 0.88), y_cab_floor + 0.06, z_nose - 0.02), flat=True)

    # Brand grille signature
    if "hino" in vid:
        b.add(hs_bevel(box(cab_w * 0.56, 0.24, 0.03), 0.008, 2), "plastic_black", M(0, y_cab_floor + 0.28, z_nose + 0.005))
        for k in range(2):
            b.add(box(cab_w * 0.52, 0.028, 0.02), "chrome", M(0, y_cab_floor + 0.22 + k * 0.10, z_nose + 0.018), flat=True)
    elif "isuzu" in vid:
        b.add(box(cab_w * 0.58, 0.22, 0.03), "plastic_black", M(0, y_cab_floor + 0.28, z_nose + 0.005), flat=True)
        for k in range(3):
            b.add(box(cab_w * 0.54, 0.020, 0.02), "chrome", M(0, y_cab_floor + 0.20 + k * 0.07, z_nose + 0.018), flat=True)
    elif "howo" in vid or "sinotruk" in vid or "foton" in vid or "faw" in vid:
        b.add(box(cab_w * 0.54, 0.42, 0.03), "plastic_black", M(0, y_cab_floor + 0.34, z_nose + 0.005), flat=True)
        for k in range(4):
            b.add(box(cab_w * 0.48 - k * 0.03, 0.024, 0.02), "chrome", M(0, y_cab_floor + 0.20 + k * 0.09, z_nose + 0.018), flat=True)
        b.add(box(cab_w * 0.88, 0.08, 0.14), "plastic_black", M(0, cab_roof_y - 0.05, z_ws_top + 0.08), flat=True)
    else:
        b.add(box(cab_w * 0.52, 0.20, 0.03), "plastic_black", M(0, y_cab_floor + 0.26, z_nose + 0.005), flat=True)
        b.add(box(cab_w * 0.46, 0.024, 0.02), "chrome", M(0, y_cab_floor + 0.28, z_nose + 0.018), flat=True)

    # Cab A-pillars, B-pillars, rear bulkhead wall + rear window + roof cap
    for sx in (1, -1):
        b.add(sweep([(sx * (cab_hw - 0.04), y_belt, z_ws_bot), (sx * (cab_hw - 0.05), cab_roof_y - 0.04, z_ws_top)], 0.048, 6), "paint", tint=1)
        b.add(box(0.08, cab_roof_y - y_cab_floor, 0.22), "paint", M(sx * (cab_hw - 0.04), 0.5 * (cab_roof_y + y_cab_floor), z_cab_b + 0.11), flat=True, tint=1)
        # Cab boarding step & fender flare behind front wheel
        b.add(box(0.14, 0.04, 0.44), "steel_dark", M(sx * (cab_hw - 0.03), y_cab_floor - 0.18, z_ws_bot - 0.30), flat=True)
        b.add(box(0.06, 0.18, 0.48), "paint", M(sx * (cab_hw - 0.02), y_cab_floor - 0.02, z_cab_b + 0.24), flat=True, tint=1)
    # Rear cab wall + rear cab window
    b.add(box(cab_w, y_belt - y_cab_floor + 0.12, 0.06), "paint", M(0, 0.5 * (y_belt + y_cab_floor), z_cab_b + 0.03), flat=True, tint=1)
    b.add(box(cab_w, 0.14, 0.06), "paint", M(0, cab_roof_y - 0.07, z_cab_b + 0.03), flat=True, tint=1)
    g.add(box(cab_w * 0.62, cab_roof_y - y_belt - 0.20, 0.020), "glass", M(0, 0.5 * (cab_roof_y + y_belt), z_cab_b + 0.03))
    # Cab roof + optional wind deflector + beacon
    b.add(hs_subd(loft([rsec(cab_w * 0.96, cab_roof_y - 0.08, cab_roof_y, z_cab_b + 0.02, 0.08),
                        rsec(cab_w * 0.94, cab_roof_y - 0.08, cab_roof_y, z_ws_top + 0.04, 0.08)]), 1, 0.010), "paint", tint=1)
    if deflector:
        def_h = min(0.45, max(0.18, H - cab_roof_y - 0.08))
        b.add(hs_subd(loft([rsec(cab_w * 0.88, cab_roof_y, cab_roof_y + def_h, z_cab_b + 0.08, 0.08),
                            rsec(cab_w * 0.82, cab_roof_y, cab_roof_y + 0.05, z_ws_top + 0.12, 0.06)]), 1, 0.008), "paint", tint=1)
    if beacon:
        b.add(cyl(0.065, 0.075, 0.11, 10), "beacon", M(0, cab_roof_y + 0.055, z_ws_top - 0.14))

    # Front windshield glass + wipers
    ws_grid = [[(wx, y_belt + 0.02, z_ws_bot + 0.01), (wx * 0.97, cab_roof_y - 0.05, z_ws_top + 0.01)]
               for wx in (-cab_hw + 0.06, -cab_hw * 0.3, cab_hw * 0.3, cab_hw - 0.06)]
    g.add(solid_loft(ws_grid, 0.016), "glass")
    for sx in (-0.34, 0.34):
        b.add(box(0.48, 0.016, 0.016), "rubber", M(sx, y_belt + 0.05, z_ws_bot + 0.025, 0, 0, 0.08), flat=True)

    # Openable cab doors `door_fl` (+X left, -1.10 rad) & `door_fr` (-X right, +1.10 rad) with side windows & commercial mirrors
    z_dh_f = z_ws_bot - 0.03
    z_dh_b = z_cab_b + 0.22
    d_len = z_dh_f - z_dh_b
    d_zc = 0.5 * (z_dh_f + z_dh_b)
    d_h_lo = y_belt - (y_cab_floor - 0.06)
    d_yc = (y_cab_floor - 0.06) + d_h_lo * 0.5
    win_h = cab_roof_y - y_belt - 0.08
    for dname, sx, ang in (("door_fl", 1, -1.10), ("door_fr", -1, 1.10)):
        dh = B.add_hinged_door(dname, hinge_pos=(sx * (cab_hw - 0.02), d_yc, z_dh_f), open_axis="y", open_angle=ang)
        dp = dh.part()
        dp.add(hs_bevel(box(0.055, d_h_lo, d_len), 0.009, 2), "paint", M(sx * (cab_hw - 0.02), d_yc, d_zc), tint=1)
        dp.add(box(0.020, d_h_lo * 0.80, d_len * 0.84), "plastic_black", M(sx * (cab_hw - 0.05), d_yc, d_zc), flat=True)
        dp.add(box(0.024, 0.028, 0.14), "plastic_black", M(sx * (cab_hw + 0.012), y_belt - 0.12, z_dh_b + 0.16), flat=True)
        # Window frame & clear glass
        dp.add(box(0.035, win_h, 0.045), "plastic_black", M(sx * (cab_hw - 0.025), y_belt + win_h * 0.5, z_dh_b + 0.022), flat=True)
        dp.add(box(0.035, 0.045, d_len * 0.85), "plastic_black", M(sx * (cab_hw - 0.025), cab_roof_y - 0.06, d_zc - 0.04), flat=True)
        dh.glass().add(box(0.016, win_h - 0.04, d_len * 0.82), "glass", M(sx * (cab_hw - 0.025), y_belt + win_h * 0.48, d_zc - 0.03))
        # Commercial twin-arm truck mirror assembly
        mx = sx * (cab_hw + 0.16)
        dp.add(sweep([(sx * (cab_hw - 0.01), y_belt + 0.06, z_dh_f - 0.04), (mx, y_belt + 0.10, z_dh_f + 0.06)], 0.012, 6), "steel_dark")
        dp.add(sweep([(sx * (cab_hw - 0.02), cab_roof_y - 0.12, z_dh_f - 0.12), (mx, cab_roof_y - 0.16, z_dh_f + 0.06)], 0.012, 6), "steel_dark")
        dp.add(hs_bevel(box(0.065, 0.28, 0.12), 0.012, 2), "plastic_black", M(mx, y_belt + 0.24, z_dh_f + 0.07))
        dp.add(box(0.012, 0.24, 0.10), "chrome", M(mx, y_belt + 0.24, z_dh_f + 0.005), flat=True)

    # Hollow cab interior: floor, engine doghouse, dashboard, gearstick, driver & co-driver seats, steering wheel
    intr.add(box(cab_w - 0.14, 0.05, cab_len - 0.16), "carpet", M(0, y_cab_floor - 0.02, 0.5 * (z_ws_bot + z_cab_b)), flat=True)
    intr.add(box(0.36, 0.18, cab_len * 0.55), "plastic_black", M(0, y_cab_floor + 0.09, 0.5 * (z_ws_bot + z_cab_b)), flat=True)
    sx_d = cab_hw * 0.48
    seat_y = y_cab_floor + 0.44
    seat_z = z_cab_b + (0.62 if sleeper else 0.44)
    wc = CAR["wheel_c"]
    dash_z0 = seat_z + wc[2] + 0.14
    dash_z1 = z_ws_bot - 0.04
    intr.add(hs_bevel(box(cab_w - 0.22, 0.22, max(0.28, dash_z1 - dash_z0)), 0.02, 2), "plastic_black",
             M(0, y_cab_floor + 0.27, 0.5 * (dash_z0 + dash_z1)))
    intr.add(sweep([(0.04, y_cab_floor + 0.16, seat_z + 0.14), (0.06, y_cab_floor + 0.46, seat_z + 0.18)], 0.012, 6), "steel_dark")
    ped_h = max(0.08, (seat_y - 0.08) - y_cab_floor)
    for sx_s in (sx_d, -sx_d):
        intr.add(box(0.30, ped_h, 0.32), "steel_dark", M(sx_s, y_cab_floor + ped_h * 0.5, seat_z - 0.02), flat=True)
        intr.add(cyl(0.055, 0.055, ped_h, 8), "steel_dark", M(sx_s, y_cab_floor + ped_h * 0.5, seat_z - 0.02))
        intr.add(hs_bevel(box(0.46, 0.10, 0.44), 0.02, 2), "vinyl", M(sx_s, seat_y - 0.04, seat_z - 0.02))
        intr.add(hs_bevel(box(0.44, 0.56, 0.09), 0.02, 2), "vinyl", M(sx_s, seat_y + 0.26, seat_z - 0.25, -0.10))
        intr.add(box(0.22, 0.14, 0.07), "vinyl", M(sx_s, seat_y + 0.58, seat_z - 0.30, -0.10), flat=True)
    B.anchors["seat"] = (sx_d, seat_y, seat_z)
    B.anchors["seat2"] = (-sx_d, seat_y, seat_z)
    _add_steering_wheel(B, (sx_d + wc[0], seat_y + wc[1], seat_z + wc[2]), tilt=-0.65, r=0.19)

    return b, g, intr, y_frame, zf, zr, z_cab_b


def _add_cargo_barn_doors(B, box_w, y0, y1, z_rear, mat="paint", tint=1):
    """Openable double rear cargo/container barn doors `trunk_l` & `trunk_r`."""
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

    # Hollow cargo bed floor + front bulkhead
    b.add(box(Wd - 0.04, 0.06, b_len), "steel_dark", M(0, y_bed, b_zc), flat=True)
    for k in range(5):
        px = (-0.36 + k * 0.18) * (Wd - 0.08)
        b.add(box((Wd - 0.12) * 0.16, 0.022, b_len - 0.08), "wood_weathered", M(px, y_bed + 0.038, b_zc), flat=True)

    if is_tarp:
        # Lower drop-side steel bed + arched hoop frame + pleated green/blue canvas tarpaulin cover
        side_h = box_h * 0.34
        b.add(box(Wd - 0.04, side_h, 0.045), "paint", M(0, y_bed + side_h * 0.5, z_b1 - 0.022), flat=True, tint=1)
        for sx in (1, -1):
            b.add(box(0.045, side_h, b_len), "paint", M(sx * (Wd * 0.5 - 0.025), y_bed + side_h * 0.5, b_zc), flat=True, tint=1)
            for kz in range(6):
                rz = z_b0 + 0.10 + kz * (b_len - 0.20) / 5
                b.add(box(0.055, side_h + 0.04, 0.04), "steel_dark", M(sx * (Wd * 0.5 - 0.022), y_bed + side_h * 0.5, rz), flat=True)
        # Tarpaulin canopy shell (open rear doorway for barn flap doors!)
        tarp_col = "#2f5e42" if "hino" in sp["id"] or "kia" in sp["id"] else "#2b4f78"
        tarp_y0 = y_bed + side_h
        tarp_h = y_top - tarp_y0
        for sx in (1, -1):
            b.add(box(0.038, tarp_h - 0.12, b_len), tarp_col, M(sx * (Wd * 0.5 - 0.022), tarp_y0 + (tarp_h - 0.12) * 0.5, b_zc), flat=True)
        b.add(box(Wd - 0.04, tarp_h - 0.10, 0.04), tarp_col, M(0, tarp_y0 + (tarp_h - 0.10) * 0.5, z_b1 - 0.02), flat=True)
        b.add(hs_subd(loft([rsec(Wd - 0.04, y_top - 0.16, y_top, z_b0, 0.12),
                            rsec(Wd - 0.04, y_top - 0.16, y_top, z_b1, 0.12)]), 1, 0.01), tarp_col)
        _add_cargo_barn_doors(B, Wd, y_bed + 0.04, y_top - 0.12, z_b0 + 0.02, mat=tarp_col, tint=0)
    else:
        # Hollow corrugated aluminum box or insulated white FRP reefer box
        wall_col = "#f4f5f7" if is_reefer else "#e6e9ed"
        b.add(box(Wd - 0.04, box_h, 0.05), wall_col, M(0, y_bed + box_h * 0.5, z_b1 - 0.025), flat=True)
        b.add(box(Wd - 0.02, 0.055, b_len), wall_col, M(0, y_top - 0.028, b_zc), flat=True)
        for sx in (1, -1):
            b.add(box(0.048, box_h, b_len), wall_col, M(sx * (Wd * 0.5 - 0.024), y_bed + box_h * 0.5, b_zc), flat=True)
            b.add(box(0.055, 0.06, b_len + 0.02), "galv", M(sx * (Wd * 0.5 - 0.022), y_top - 0.02, b_zc), flat=True)
            b.add(box(0.055, 0.06, b_len + 0.02), "galv", M(sx * (Wd * 0.5 - 0.022), y_bed + 0.03, b_zc), flat=True)
            if not is_reefer:
                # Corrugation vertical ribs along box sides
                n_ribs = max(8, int(b_len / 0.36))
                for kr in range(n_ribs):
                    rz = z_b0 + 0.18 + kr * (b_len - 0.36) / max(1, n_ribs - 1)
                    b.add(box(0.018, box_h - 0.14, 0.032), "alu", M(sx * (Wd * 0.5 + 0.002), y_bed + box_h * 0.5, rz), flat=True)
            # Side amber clearance lights
            for lz in (z_b0 + 0.30, z_b1 - 0.30):
                b.add(box(0.02, 0.032, 0.065), "lens_amber", M(sx * (Wd * 0.5 + 0.004), y_bed + 0.05, lz), flat=True)
        # Rear corner frame uprights around open doorway
        for sx in (1, -1):
            b.add(box(0.07, box_h, 0.06), "galv", M(sx * (Wd * 0.5 - 0.035), y_bed + box_h * 0.5, z_b0 + 0.03), flat=True)
        if is_reefer:
            # Thermo King / Denso nose-mounted refrigeration condenser unit over cab
            b.add(hs_subd(box(Wd * 0.68, 0.44, 0.46), 1, 0.03), "#f4f5f7", M(0, y_top - 0.28, z_b1 + 0.22))
            b.add(box(Wd * 0.54, 0.26, 0.03), "plastic_black", M(0, y_top - 0.28, z_b1 + 0.45), flat=True)
        _add_cargo_barn_doors(B, Wd, y_bed + 0.04, y_top - 0.04, z_b0 + 0.02, mat=wall_col, tint=0)


def _build_container_truck(B, sp):
    """Build 15.2m Howo Sitrak 6x4 Tractor + 40ft Corrugated ISO Container Semi-Trailer."""
    L, Wd, H = sp["dims_m"]
    z_front = L * 0.5 - 0.03
    z_rear = -L * 0.5 + 0.03
    z_trac_rear = z_front - 6.10

    b, _, _, y_frame, _, z_trac_r, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 2.25, z_front, z_trac_rear,
        ax_cfg="6x4", sleeper=True, nose_semi=False, deflector=True, skip_rear_plate=True,
    )
    # Remove default plate_R from tractor tail so we mount plate_R on the semi-trailer tail!
    # Fifth-wheel coupling saddle on tractor rear
    b.add(cyl(0.46, 0.48, 0.12, 16), "steel_dark", M(0, y_frame + 0.10, z_trac_r))

    # 40ft skeletal semi-trailer chassis + tandem/tri-axle trailer dual wheels + landing gear
    tr_z1 = z_cab_b - 0.65
    tr_z0 = z_rear
    tr_len = tr_z1 - tr_z0
    tr_zc = 0.5 * (tr_z0 + tr_z1)
    rw = sp["wheel_r"]
    wx_r = Wd * 0.5 - 0.26
    for i, tz in enumerate((tr_z0 + 1.25, tr_z0 + 2.55, tr_z0 + 3.85), 1):
        for sx, nm in ((1, "l"), (-1, "r")):
            B.wheel(f"wheel_t{i}{nm}", (sx * wx_r, rw, tz), rw, 0.27, style="heavy", dual=True, side=sx)
    for sx in (1, -1):
        b.add(box(0.11, 0.24, tr_len), "steel_dark", M(sx * (Wd * 0.24), y_frame + 0.14, tr_zc), flat=True)
        # Landing gear legs
        b.add(box(0.12, y_frame - 0.22, 0.12), "steel_dark", M(sx * (Wd * 0.30), 0.5 * (y_frame + 0.28), tr_z1 - 2.30), flat=True)
        b.add(box(0.24, 0.04, 0.26), "steel_dark", M(sx * (Wd * 0.30), 0.30, tr_z1 - 2.30), flat=True)
        # Side underrun guard rails
        b.add(box(0.04, 0.14, 4.2), "alu", M(sx * (Wd * 0.45), y_frame - 0.18, 0.5 * (tr_z1 - 2.5 + tr_z0 + 4.4)), flat=True)
    # Trailer rear bumper + tail lights + trailer plate_R
    b.add(box(Wd * 0.92, 0.14, 0.10), "steel_dark", M(0, max(0.42, y_frame - 0.20), tr_z0 + 0.04), flat=True)
    for sx in (1, -1):
        b.add(box(0.36, 0.11, 0.04), "lens_red", M(sx * (Wd * 0.36), y_frame - 0.02, tr_z0), flat=True)
    B.plate("R", (0.0, max(0.42, y_frame - 0.20), tr_z0 - 0.015), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

    # 40ft Hollow Corrugated ISO Shipping Container (top = H)
    c_z0, c_z1 = tr_z0 + 0.08, tr_z0 + 12.15
    c_len = c_z1 - c_z0
    c_zc = 0.5 * (c_z0 + c_z1)
    cy0 = y_frame + 0.28
    cy1 = H - 0.02
    ch = cy1 - cy0
    b.add(box(Wd - 0.04, 0.06, c_len), "wood_weathered", M(0, cy0 + 0.03, c_zc), flat=True)
    b.add(box(Wd - 0.04, 0.06, c_len), "paint", M(0, cy1 - 0.03, c_zc), flat=True, tint=1)
    b.add(box(Wd - 0.04, ch, 0.06), "paint", M(0, 0.5 * (cy0 + cy1), c_z1 - 0.03), flat=True, tint=1)
    for sx in (1, -1):
        b.add(box(0.055, ch, c_len), "paint", M(sx * (Wd * 0.5 - 0.028), 0.5 * (cy0 + cy1), c_zc), flat=True, tint=1)
        b.add(box(0.08, ch, 0.08), "paint", M(sx * (Wd * 0.5 - 0.04), 0.5 * (cy0 + cy1), c_z0 + 0.04), flat=True, tint=1)
        # Bold vertical ISO container corrugations
        for kr in range(28):
            rz = c_z0 + 0.25 + kr * (c_len - 0.50) / 27
            b.add(box(0.024, ch - 0.16, 0.10), "paint", M(sx * (Wd * 0.5 + 0.002), 0.5 * (cy0 + cy1), rz), flat=True, tint=1)
    _add_cargo_barn_doors(B, Wd, cy0 + 0.05, cy1 - 0.05, c_z0 + 0.03, mat="paint", tint=1)


def _build_dump_truck(B, sp):
    """Build 8x4 Howo 4 chân Dump Truck with hinged lifting dump_bed & hydraulic ram."""
    L, Wd, H = sp["dims_m"]
    b, _, _, y_frame, _, zr, z_cab_b = _build_truck_cab_and_chassis(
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

    # Hydraulic lift cylinder base + articulated dump bed pivot (rotates -0.68 around X to lift front UP!)
    b.add(cyl(0.085, 0.095, 0.85, 10), "chrome", M(0, h_bed + 0.35, z_b1 - 0.32, 0.35))
    dh = B.pivot("dump_bed", pos=(0.0, h_bed, z_b0 + 0.15), extras={"joint": "special", "label": "Nâng ben", "openAxis": "x", "openAngle": -0.68})
    dp = dh.part()
    # Hollow heavy steel U-ribbed dump body + cab shield canopy + child-pivoted rear dump tailgate
    dp.add(box(Wd - 0.08, 0.08, b_len), "steel_dark", M(0, h_bed + 0.04, b_zc), flat=True)
    dp.add(box(Wd - 0.06, bed_h, 0.07), "paint", M(0, h_bed + bed_h * 0.5, z_b1 - 0.035), flat=True, tint=1)
    dp.add(hs_bevel(box(Wd - 0.04, 0.08, 0.55), 0.012, 2), "paint", M(0, y_top, z_b1 + 0.22, -0.10), tint=1)
    th = B.pivot("trunk", parent="dump_bed", pos=(0.0, bed_h - 0.04, -0.11),
                 extras={"joint": "trunk", "trunkKind": "tailgate", "openAxis": "x", "openAngle": 0.72})
    tp = th.part()
    tp.add(box(Wd - 0.10, bed_h * 0.92, 0.06), "paint", M(0, h_bed + bed_h * 0.48, z_b0 + 0.03), flat=True, tint=1)
    tp.add(box(Wd - 0.08, 0.07, 0.08), "steel_dark", M(0, h_bed + bed_h * 0.92, z_b0 + 0.03), flat=True)
    for sx in (1, -1):
        dp.add(box(0.06, bed_h, b_len), "paint", M(sx * (Wd * 0.5 - 0.04), h_bed + bed_h * 0.5, b_zc), flat=True, tint=1)
        dp.add(box(0.09, 0.08, b_len + 0.04), "paint", M(sx * (Wd * 0.5 - 0.03), y_top - 0.02, b_zc), flat=True, tint=1)
        for kz in range(5):
            rz = z_b0 + 0.20 + kz * (b_len - 0.40) / 4
            dp.add(box(0.09, bed_h, 0.11), "paint", M(sx * (Wd * 0.5 - 0.02), h_bed + bed_h * 0.5, rz), flat=True, tint=1)
    # Rear hinge trunnions on chassis
    b.add(cyl(0.06, 0.06, Wd * 0.65, 10), "steel_dark", M(0, h_bed, z_b0 + 0.15, 0, 0, pi / 2))


def _build_mixer_truck(B, sp):
    """Build 6x4 Sinotruk Howo Concrete Mixer Truck with rotating tilted `mixer_drum`."""
    L, Wd, H = sp["dims_m"]
    b, _, _, y_frame, _, zr, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 2.05, L * 0.5 - 0.03, -L * 0.5 + 0.03,
        ax_cfg="6x4", sleeper=True, nose_semi=False, deflector=False,
    )
    # Rear mixer subframe, front A-frame pedestal, water tank, rear roller cradle & discharge chute
    z_m1 = z_cab_b - 0.20
    z_m0 = -L * 0.5 + 0.25
    h_drum = y_frame + 1.25
    z_drum = 0.5 * (z_m1 + z_m0) + 0.15
    b.add(box(Wd * 0.48, 0.12, z_m1 - z_m0), "steel_dark", M(0, y_frame + 0.08, 0.5 * (z_m1 + z_m0)), flat=True)
    # Front pedestal & gearbox + cylindrical water tank behind cab
    b.add(hs_bevel(box(0.75, 1.05, 0.45), 0.03, 2), "steel_dark", M(0, y_frame + 0.62, z_m1 - 0.28))
    b.add(cyl(0.26, 0.26, 1.35, 12), "alu", M(0, y_frame + 1.48, z_m1 + 0.02, 0, 0, pi / 2))
    # Rear A-frame roller cradle + charging hopper & swivel concrete chute
    for sx in (1, -1):
        b.add(sweep([(sx * 0.45, y_frame + 0.12, zr - 0.55), (sx * 0.45, y_frame + 1.45, z_m0 + 0.45)], 0.065, 6), "steel_dark")
    b.add(cyl(0.36, 0.20, 0.48, 12), "steel_dark", M(0, H - 0.36, z_m0 + 0.10, -0.25))
    b.add(hs_bevel(box(0.32, 0.16, 1.15), 0.02, 2), "steel_dark", M(0, y_frame + 0.62, z_m0 - 0.15, -0.35))

    # Rotating concrete mixing drum tilted upward toward rear (rot=(+0.20, 0, 0) lifts -Z!)
    tilt = 0.20
    mh = B.pivot("mixer_drum", pos=(0.0, h_drum, z_drum), rot=(tilt, 0.0, 0.0),
                 extras={"joint": "special", "label": "Xoay bồn trộn", "openAxis": "z", "openAngle": 6.283})
    mp = mh.part()
    drum_prof = [
        (0.58, -2.35),
        (0.90, -1.55),
        (1.14, -0.60),
        (1.16, 0.45),
        (0.94, 1.45),
        (0.48, 2.25),
        (0.0, 2.35),
    ]
    mp.add(lathe(drum_prof, 18), "paint", M(0, h_drum, z_drum, pi / 2 + tilt), tint=1)
    # Raised helical spiral stripe ribs wrapping around drum so rotation is vividly visible
    n_hel = 24
    hel_pts = []
    for k in range(n_hel + 1):
        t = k / n_hel
        zz_loc = -2.20 + t * 4.20
        r_loc = 1.18 * sin(0.32 + t * 2.30)
        ang = t * 4.0 * pi
        # Transform drum-local (x, y, z) by Rx(tilt) around (0, h_drum, z_drum)
        lx, ly, lz = r_loc * cos(ang), r_loc * sin(ang), zz_loc
        wy = h_drum + ly * cos(tilt) - lz * sin(tilt)
        wz = z_drum + ly * sin(tilt) + lz * cos(tilt)
        hel_pts.append((lx, wy, wz))
    mp.add(sweep(hel_pts, 0.048, 6), "#d46624")


def _build_garbage_truck(B, sp):
    """Build Hino Urban Garbage Compactor Truck with lifting rear `compactor` hopper."""
    L, Wd, H = sp["dims_m"]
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

    # Ribbed compactor main tank body + hazard side stripes
    b.add(hs_bevel(box(Wd - 0.06, bh, b_len), 0.04, 2), "paint", M(0, 0.5 * (y0 + y_top), b_zc), tint=1)
    for sx in (1, -1):
        for kz in range(4):
            rz = z_hop_hinge + 0.25 + kz * (b_len - 0.50) / 3
            b.add(box(0.04, bh - 0.16, 0.08), "paint", M(sx * (Wd * 0.5 - 0.015), 0.5 * (y0 + y_top), rz), flat=True, tint=1)
        b.add(box(0.02, 0.10, b_len * 0.85), "sign_yellow", M(sx * (Wd * 0.5 - 0.015), y0 + 0.22, b_zc), flat=True)

    # Articulated rear compactor tailgate hopper (hinge at top edge, +0.72 around X lifts UP & BACKWARD!)
    ch = B.pivot("compactor", pos=(0.0, y_top - 0.06, z_hop_hinge),
                 extras={"joint": "trunk", "trunkKind": "hatch", "openAxis": "x", "openAngle": 0.72})
    cp = ch.part()
    hop_z0 = -L * 0.5 + 0.06
    hop_len = z_hop_hinge - hop_z0
    hop_zc = 0.5 * (hop_z0 + z_hop_hinge)
    cp.add(hs_subd(loft([
        rsec(Wd - 0.14, y0 + 0.12, y_top - 0.42, hop_z0, 0.08),
        rsec(Wd - 0.08, y0 - 0.02, y_top - 0.02, z_hop_hinge, 0.08),
    ]), 1, 0.012), "paint", tint=1)
    # Loading trough lip, safety steps & grab bars
    cp.add(box(Wd * 0.78, 0.22, 0.34), "steel_dark", M(0, y0 + 0.14, hop_z0 + 0.14), flat=True)
    for sx in (1, -1):
        cp.add(box(0.24, 0.04, 0.22), "steel_dark", M(sx * (Wd * 0.36), y0 - 0.04, hop_z0 + 0.14), flat=True)
        cp.add(cyl(0.018, 0.018, 0.75, 8), "chrome", M(sx * (Wd * 0.45), y0 + 0.52, hop_z0 + 0.08))


def _build_crane_truck(B, sp):
    """Build Hyundai / Hino Knuckle-Boom Crane Truck with slewing `crane_turret` & lifting `crane_boom`."""
    L, Wd, H = sp["dims_m"]
    b, _, _, y_frame, _, _, z_cab_b = _build_truck_cab_and_chassis(
        B, sp, 1.85, L * 0.5 - 0.03, -L * 0.5 + 0.03,
        ax_cfg="4x2", sleeper=False, nose_semi=False, deflector=False,
    )
    z_crane = z_cab_b - 0.48
    z_b1 = z_crane - 0.45
    z_b0 = -L * 0.5 + 0.06
    b_len = z_b1 - z_b0
    b_zc = 0.5 * (z_b0 + z_b1)
    y_bed = y_frame + 0.18
    side_h = 0.46

    # Hydraulic outrigger stabilizers behind cab + drop-side cargo deck
    for sx in (1, -1):
        b.add(box(0.22, 0.52, 0.22), "steel_dark", M(sx * (Wd * 0.44), y_frame - 0.10, z_crane), flat=True)
        b.add(box(0.26, 0.06, 0.26), "sign_yellow", M(sx * (Wd * 0.44), y_frame - 0.36, z_crane), flat=True)
    b.add(box(Wd - 0.04, 0.07, b_len), "steel_dark", M(0, y_bed, b_zc), flat=True)
    for k in range(5):
        px = (-0.36 + k * 0.18) * (Wd - 0.08)
        b.add(box((Wd - 0.12) * 0.16, 0.022, b_len - 0.08), "wood_weathered", M(px, y_bed + 0.045, b_zc), flat=True)
    for sx in (1, -1):
        b.add(box(0.05, side_h, b_len), "paint", M(sx * (Wd * 0.5 - 0.025), y_bed + side_h * 0.5 + 0.03, b_zc), flat=True, tint=1)
    b.add(box(Wd - 0.04, side_h, 0.05), "paint", M(0, y_bed + side_h * 0.5 + 0.03, z_b1 - 0.025), flat=True, tint=1)
    b.add(box(Wd - 0.04, side_h, 0.05), "paint", M(0, y_bed + side_h * 0.5 + 0.03, z_b0 + 0.025), flat=True, tint=1)

    # Static crane pedestal base
    b.add(hs_bevel(box(Wd * 0.88, 0.28, 0.62), 0.02, 2), "steel_dark", M(0, y_bed + 0.12, z_crane))

    # Articulated slewing crane turret (`openAxis="y"`) -> articulated boom (`openAxis="x"`, pointing -Z so +0.55 lifts UP!)
    y_tur = y_bed + 0.26
    y_boom_piv = min(H - 0.38, y_bed + 1.45)
    th = B.pivot("crane_turret", pos=(0.0, y_tur, z_crane),
                 extras={"joint": "special", "label": "Quay cần cẩu", "openAxis": "y", "openAngle": 1.25})
    tp = th.part()
    tp.add(cyl(0.20, 0.24, y_boom_piv - y_tur + 0.10, 12), "paint", M(0, 0.5 * (y_tur + y_boom_piv), z_crane), tint=1)
    tp.add(hs_bevel(box(0.28, 0.32, 0.32), 0.02, 2), "steel_dark", M(0, y_boom_piv, z_crane))

    bh = B.pivot("crane_boom", parent="crane_turret", pos=(0.0, y_boom_piv, z_crane),
                 extras={"joint": "special", "label": "Nâng cần cẩu", "openAxis": "x", "openAngle": 0.55})
    bp = bh.part()
    boom_len = min(4.2, b_len * 0.82)
    z_tip = z_crane - boom_len
    y_tip = min(H - 0.08, y_boom_piv + 0.35)
    bp.add(sweep([(0.0, y_boom_piv, z_crane), (0.0, y_tip, z_tip)], 0.12, 8), "paint", tint=1)
    bp.add(sweep([(0.0, y_boom_piv - 0.18, z_crane - 0.10), (0.0, y_boom_piv + 0.14, z_crane - 1.35)], 0.045, 8), "chrome")
    bp.add(sweep([(0.0, y_tip, z_tip + 0.05), (0.0, y_tip - 0.36, z_tip + 0.05)], 0.015, 6), "steel_dark")
    bp.add(hs_bevel(box(0.14, 0.20, 0.10), 0.015, 2), "steel_dark", M(0, y_tip - 0.42, z_tip + 0.05))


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
