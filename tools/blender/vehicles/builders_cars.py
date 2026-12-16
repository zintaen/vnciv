"""Parametric articulated passenger car, SUV, MPV, pickup, van, vintage, jeep, and supercar builder
for packs veh_06_cars_vn through veh_13_cars_cn_ru (all 256 `car_monocoque` vehicles).

Entry point: `build_car(B: ArticulatedVB, sp: dict)`

Architecture:
  - True hollow cabin & real openable door/trunk/tailgate apertures with 8-10mm dark shutlines.
  - Articulated door pivots (`door_fl`, `door_fr`, `door_rl`, `door_rr`) supporting `hinged`,
    `coach`, `slide`, and `scissor` kinematics with outer painted skin, window frame,
    translucent glass (`dh.glass()`), interior door card + armrest, handles, and front side mirrors.
  - Articulated rear trunk pivots (`trunk`, or `trunk_l` + `trunk_r` barn doors) supporting
    `decklid`, `hatch`, `tailgate`, `side_swing`, and `barn` kinematics over hollow trunk tubs,
    corrugated pickup beds, and mid-engine V8/V10 engine bays.
  - Full hollow interior (`interior`), tilted steering wheel (`steering`), calibrated seat anchors
    (`seat`, `seat2`, `seat3`, `seat4`) matching `CAR` / `SEAT_HIP` ergonomics with verified headroom.
  - 47 brand grilles, 19 headlamp/DRL styles, distinctive body/roof silhouettes, and `wheel_styled`.
"""
from __future__ import annotations

import math
from math import atan2, cos, pi, sin, sqrt

from vehicles.core import (
    CAR,
    M,
    box,
    cyl,
    hs_bevel,
    loft,
    rsec,
    solid_loft,
    sphere,
    sweep,
)

# ---------------------------------------------------------------------------
# Parametric Layout & Continuous Body-Section Evaluator
# ---------------------------------------------------------------------------

def _clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def _lerp(a, b, t):
    return a + (b - a) * t


def _smoothstep(t):
    t = _clamp(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _car_layout(sp):
    """Compute consistent world-space coordinates, apertures, and seat ergonomics from spec."""
    L, W, H = (float(c) for c in sp["dims_m"])
    wb = float(sp["wheelbase_m"])
    cl = float(sp.get("clearance_m", 0.16))
    rw = float(sp["wheel_r"])
    st = sp.get("style", {})
    body = st.get("body", "sedan")
    doors = tuple(st.get("doors", ("fl", "fr", "rl", "rr")))
    has_rear_doors = any(d.startswith("r") for d in doors)
    seats = int(sp.get("seats", 4))
    trunk_kind = st.get("trunk", "decklid")

    h0 = _clamp(cl, 0.09, rw * 0.85)
    ovh = max(0.40, L - wb)
    if st.get("cabover_mini") or body == "cabover_truck":
        rf = 0.36
    elif body in ("pickup", "van") or st.get("panel_van"):
        rf = 0.42
    elif st.get("long_hood"):
        rf = 0.44
    else:
        rf = 0.48
    zf = L * 0.5 - ovh * rf
    zr = zf - wb

    ar = rw + _clamp(rw * 0.16, 0.044, 0.066)
    tw = _clamp(W * 0.125, 0.16, 0.27)
    wx = W * 0.5 - tw * 0.5 - 0.016

    # Realistic automotive beltline ratios (sleek real-world cabin vs lower body proportions)
    y_door0 = h0 + _clamp(H * 0.052, 0.048, 0.095)
    if body == "supercar" or st.get("wedge"):
        y_belt = H * 0.69
    elif body in ("coupe", "roadster"):
        y_belt = H * 0.69
    elif body == "mpv":
        y_belt = H * 0.60
    elif body == "van":
        y_belt = H * 0.56
    elif body == "cabover_truck":
        y_belt = H * 0.50
    elif body == "jeep_open":
        y_belt = H * 0.55
    elif body in ("suv", "mini_suv", "pickup", "crossover"):
        y_belt = H * 0.645
    else:
        y_belt = H * 0.665
    y_belt = max(y_belt, y_door0 + 0.34, rw + ar * 0.54)

    y_arch_top = max(y_belt, rw + ar + 0.042)
    if st.get("wedge"):
        y_nose = y_belt * 0.56
    elif body == "supercar" or st.get("grille") in ("porsche_low", "ferrari_wide", "lambo_y"):
        y_nose = y_belt * 0.64
    elif body in ("sedan", "hatch", "coupe", "roadster", "wagon", "crossover"):
        y_nose = y_belt * 0.78
    elif body in ("suv", "mini_suv", "pickup", "mpv"):
        y_nose = y_belt * 0.86
    elif st.get("cabover_mini") or body == "cabover_truck":
        y_nose = y_belt * 0.94
    else:
        y_nose = y_belt * 0.90
    y_nose = max(y_nose, h0 + 0.22)

    y_roof = H - 0.024
    is_open_top = bool(st.get("open_top") or body == "roadster")
    is_jeep_open = bool(body == "jeep_open")

    # Greenhouse tumblehome
    if st.get("boxy") or body in ("van", "jeep_open", "cabover_truck", "mini_suv"):
        roof_w_ratio = 0.84
    elif body in ("mpv", "suv", "pickup", "wagon"):
        roof_w_ratio = 0.77
    elif st.get("coupe_suv") or st.get("fastback") or body in ("coupe", "supercar"):
        roof_w_ratio = 0.70
    else:
        roof_w_ratio = 0.74

    # Plan-view nose / tail curve depth for sculpted rounded front & rear fascias
    is_boxy = bool(st.get("boxy") or body in ("van", "jeep_open", "cabover_truck", "mini_suv"))
    nose_sweep = 0.035 if (is_boxy or st.get("cabover_mini")) else (0.18 if body in ("supercar", "coupe", "roadster") or st.get("wedge") else 0.13)
    tail_sweep = 0.025 if (is_boxy or body == "pickup") else 0.062

    # Cowl & windshield header Z (moderate rake to avoid acute door-glass spikes)
    if st.get("cabover_mini") or body == "cabover_truck":
        z_cowl = L * 0.5 - 0.14
        z_ws_top = z_cowl - 0.16
    elif body == "van" or st.get("panel_van"):
        z_cowl = min(L * 0.5 - 0.46, zf + 0.18)
        z_ws_top = z_cowl - 0.36
    elif body == "mpv":
        z_cowl = min(L * 0.5 - 0.58, zf + 0.05)
        z_ws_top = z_cowl - 0.36
    elif is_jeep_open or st.get("g_wagon"):
        z_cowl = zf - ar * 0.80
        z_ws_top = z_cowl - 0.20
    elif body == "supercar" or st.get("mid_engine"):
        z_cowl = zf - ar * 0.05
        z_ws_top = z_cowl - 0.56
    elif st.get("long_hood"):
        z_cowl = zf - ar * 1.25
        z_ws_top = z_cowl - 0.44
    else:
        z_cowl = zf - ar * 0.88
        if body == "hatch":
            ws_rake = 0.36
        elif body in ("suv", "mini_suv", "pickup", "crossover"):
            ws_rake = 0.40
        elif body == "coupe" or st.get("fastback"):
            ws_rake = 0.44
        else:
            ws_rake = 0.42
        z_ws_top = z_cowl - ws_rake

    # Door apertures
    if st.get("cabover_mini") or body == "cabover_truck":
        z_df1 = L * 0.5 - 0.18
        z_door_end = max(zr + ar + 0.15, z_df1 - 0.96)
    elif has_rear_doors:
        z_df1 = min(z_cowl - 0.02, zf - ar - 0.03)
        if body == "pickup":
            z_door_end = max(zr + ar + 0.08, z_df1 - 1.95)
        else:
            z_door_end = max(-L * 0.5 + 0.42, zr + ar - 0.28)
        if z_df1 - z_door_end < 1.38:
            z_df1 = min(zf - ar * 0.65, z_door_end + 1.42)
    else:
        z_df1 = min(z_cowl - 0.02, zf - ar - 0.03)
        if body in ("van", "pickup"):
            z_door_end = max(zr + ar + 0.10, z_df1 - 0.95)
        else:
            z_door_end = max(zr + ar + 0.03, z_df1 - _clamp(wb * 0.46, 0.88, 1.18))

    if has_rear_doors:
        bp = 0.085
        span = z_df1 - z_door_end - bp
        dw_f = span * 0.52
        z_df0 = z_df1 - dw_f
        z_dr1 = z_df0 - bp
        z_dr0 = z_door_end
    else:
        z_df0 = z_door_end
        z_dr1 = z_dr0 = z_df0

    # Roof rear & cab back
    if is_open_top:
        z_roof_rear = z_ws_top - 0.10
        z_cab_back = z_door_end - 0.16
    elif body in ("pickup", "cabover_truck"):
        if st.get("cabover_mini") and seats >= 4:
            z_cab_back = z_df0 - 0.82
        else:
            z_cab_back = z_door_end - 0.12
        z_roof_rear = z_cab_back + 0.04
    elif body == "supercar" or st.get("mid_engine"):
        z_roof_rear = z_door_end - 0.14
        z_cab_back = z_roof_rear - 0.10
    elif body in ("hatch", "mini_suv", "van", "wagon", "jeep_open"):
        z_roof_rear = -L * 0.5 + (0.20 if body == "van" else 0.28)
        z_cab_back = z_roof_rear
    elif body == "mpv":
        z_roof_rear = -L * 0.5 + 0.30
        z_cab_back = z_roof_rear
    elif st.get("coupe_suv"):
        z_roof_rear = -L * 0.5 + 0.64
        z_cab_back = z_roof_rear - 0.20
    elif body in ("suv", "crossover"):
        z_roof_rear = -L * 0.5 + 0.32
        z_cab_back = z_roof_rear
    elif st.get("fastback") or body == "coupe":
        z_roof_rear = -L * 0.5 + 1.04
        z_cab_back = -L * 0.5 + 0.44
    else:  # classic 3-box sedan
        z_roof_rear = -L * 0.5 + 1.18
        z_cab_back = -L * 0.5 + 0.58

    # Bed floor height (pickups) or trunk floor height
    if body in ("pickup", "cabover_truck"):
        y_bed_floor = max(y_door0 + 0.14, rw * 1.38)
        y_bed_top = max(y_bed_floor + 0.34, y_belt - 0.03)
    else:
        y_bed_floor = max(y_door0 + 0.12, h0 + rw * 0.62)
        y_bed_top = y_belt

    # Seat vertical & longitudinal calibration
    if body == "supercar" or st.get("wedge"):
        target_sy = 0.305
    elif body in ("coupe", "roadster"):
        target_sy = 0.375
    elif body in ("sedan", "hatch", "wagon"):
        target_sy = 0.445
    elif body in ("crossover", "mini_suv"):
        target_sy = 0.55
    elif body in ("suv", "mpv", "pickup", "jeep_open"):
        target_sy = 0.64
    elif body == "van" and st.get("high_roof"):
        target_sy = 0.86
    else:
        target_sy = 0.74

    max_sy = (H - 0.86) if not (is_open_top or is_jeep_open) else (H - 0.68)
    seat_y = max(h0 + 0.145, min(target_sy, max_sy))
    floor_y = max(h0 + 0.035, seat_y - 0.12)

    z_steer_max = z_cowl - (0.04 if (st.get("cabover_mini") or body == "cabover_truck") else 0.10)
    if seats >= 4:
        if body in ("pickup", "cabover_truck"):
            rear_min = z_cab_back + 0.28
        elif has_rear_doors:
            rear_min = max(-L * 0.5 + 0.44, z_dr0 + 0.14)
        else:
            rear_min = max(-L * 0.5 + 0.44, z_df0 - 0.40)
        seat_z = min(z_steer_max - 0.33, (z_df1 + z_df0) * 0.5 - 0.08)
        rear_z = max(rear_min, seat_z - 0.76)
        if seat_z - rear_z < 0.62:
            seat_z = min(z_steer_max - 0.29, rear_z + 0.68)
    else:
        seat_z = min(z_steer_max - 0.33, (z_df1 + z_df0) * 0.5 - 0.08)
        rear_z = None

    sx_d = _clamp(W * 0.21, 0.30, 0.42)
    is_ev = bool(
        st.get("aero_ev")
        or (
            st.get("grille") in ("vf_v", "ev_pixel", "byd_bar")
            and sp["id"] not in ("car_vinfast_fadil", "car_vinfast_lux_a20", "car_vinfast_lux_sa20", "car_vinfast_president")
        )
        or "etron" in sp["id"]
        or "taycan" in sp["id"]
        or "_ix" in sp["id"]
        or "_i3" in sp["id"]
        or "_i4" in sp["id"]
        or "ev6" in sp["id"]
        or "ev9" in sp["id"]
    )

    roof_band = 0.22 if (body == "van" and st.get("high_roof")) else 0.0
    z_rear_edge = -L * 0.50 + tail_sweep
    z_trunk_hinge = (
        min(z_cab_back - 0.25, z_rear_edge + 0.62)
        if is_open_top
        else (z_cab_back - 0.01)
    )

    return {
        "L": L, "W": W, "H": H, "wb": wb, "h0": h0, "rw": rw, "ar": ar, "tw": tw, "wx": wx,
        "zf": zf, "zr": zr, "body": body, "st": st, "doors": doors, "trunk": trunk_kind,
        "has_rear_doors": has_rear_doors, "seats": seats, "is_ev": is_ev, "is_boxy": is_boxy,
        "is_open_top": is_open_top, "is_jeep_open": is_jeep_open, "roof_band": roof_band,
        "y_door0": y_door0, "y_belt": y_belt, "y_arch_top": y_arch_top, "y_nose": y_nose,
        "y_roof": y_roof, "y_bed_floor": y_bed_floor, "y_bed_top": y_bed_top,
        "roof_w_ratio": roof_w_ratio, "nose_sweep": nose_sweep, "tail_sweep": tail_sweep,
        "z_cowl": z_cowl, "z_ws_top": z_ws_top, "z_roof_rear": z_roof_rear, "z_cab_back": z_cab_back,
        "z_trunk_hinge": z_trunk_hinge,
        "z_df1": z_df1, "z_df0": z_df0, "z_dr1": z_dr1, "z_dr0": z_dr0, "z_door_end": z_door_end,
        "seat_y": seat_y, "floor_y": floor_y, "seat_z": seat_z, "rear_z": rear_z, "sx_d": sx_d,
        "gap": 0.0085,
    }


def _arch_y(lay, z):
    """Wheel arch cutout height at longitudinal coordinate z."""
    lo = lay["y_door0"]
    ar = lay["ar"]
    rw = lay["rw"]
    for wz in (lay["zf"], lay["zr"]):
        dz = abs(z - wz)
        if dz < ar * 0.995:
            lo = max(lo, rw + sqrt(max(0.0, ar * ar - dz * dz)))
    return lo


def _taper_at(lay, z):
    """Plan-view half-width factor in [0.80, 1.04] along z."""
    L = lay["L"]
    zf, zr = lay["zf"], lay["zr"]
    body = lay["body"]
    st = lay["st"]
    is_boxy = lay["is_boxy"]
    t_front = 0.94 if (is_boxy or st.get("cabover_mini")) else (0.82 if st.get("wedge") or body == "supercar" else 0.87)
    t_rear = 0.95 if (is_boxy or body == "pickup") else 0.88

    if z > zf:
        u = _clamp((z - zf) / max(0.05, L * 0.5 - zf), 0.0, 1.0)
        taper = _lerp(1.0, t_front, u ** 1.30)
    elif z < zr:
        u = _clamp((zr - z) / max(0.05, zr - (-L * 0.5)), 0.0, 1.0)
        taper = _lerp(1.0, t_rear, u ** 1.30)
    else:
        taper = 1.0

    flare = 0.0
    for wz in (zf, zr):
        dz = abs(z - wz)
        if dz < lay["ar"] * 1.1:
            flare += (0.022 if body in ("suv", "pickup", "supercar", "coupe") else 0.012) * _smoothstep(1.0 - dz / (lay["ar"] * 1.1))
    return taper, flare


def _belt_y_at(lay, z):
    """Continuous outer beltline / hood / deck shoulder height at z."""
    L = lay["L"]
    yb = lay["y_belt"]
    yn = lay["y_nose"]
    zc = lay["z_cowl"]
    st = lay["st"]
    body = lay["body"]

    if z > zc:
        u = _clamp((z - zc) / max(0.05, L * 0.5 - zc), 0.0, 1.0)
        y = _lerp(yb, yn, u ** 1.18)
        if body in ("supercar", "coupe") or st.get("mid_engine"):
            df = abs(z - lay["zf"]) / (lay["ar"] * 1.35)
            if df < 1.0:
                y = max(y, lay["y_arch_top"] - 0.012 * df)
    elif body in ("pickup", "cabover_truck") and z < lay["z_cab_back"]:
        y = lay["y_bed_top"]
    elif body == "supercar" and z < lay["z_door_end"]:
        u = _clamp((lay["z_door_end"] - z) / max(0.1, lay["z_door_end"] + L * 0.5), 0.0, 1.0)
        y = _lerp(yb + 0.025, yb - 0.05, u)
    elif z < lay["zr"]:
        u = _clamp((lay["zr"] - z) / max(0.05, lay["zr"] + L * 0.5), 0.0, 1.0)
        drop = 0.02 if (lay["is_boxy"] or body in ("van", "suv", "mpv")) else 0.045
        y = yb - drop * (u ** 1.4)
    else:
        if body in ("suv", "crossover", "coupe", "mpv", "sedan") and not lay["is_boxy"]:
            u = _clamp((lay["z_df1"] - z) / max(0.2, lay["z_df1"] - lay["zr"]), 0.0, 1.0)
            y = yb + 0.024 * u
        else:
            y = yb

    for wz in (lay["zf"], lay["zr"]):
        dz = abs(z - wz)
        if dz < lay["ar"] * 0.9:
            min_clear = lay["rw"] + sqrt(max(0.0, lay["ar"] ** 2 - dz * dz)) + 0.030
            y = max(y, min_clear)
    return y


def _roof_x_at(lay, z):
    taper, _ = _taper_at(lay, z)
    return lay["W"] * 0.5 * lay["roof_w_ratio"] * (0.94 + 0.06 * taper)


def _roof_y_at(lay, z):
    zc = lay["z_cowl"]
    zwt = lay["z_ws_top"]
    zrr = lay["z_roof_rear"]
    yr = lay["y_roof"] - 0.026
    st = lay["st"]
    if z >= zwt:
        u = _clamp((z - zwt) / max(0.05, zc - zwt), 0.0, 1.0)
        return _lerp(yr, _belt_y_at(lay, zc), u)
    if z <= zrr:
        return yr - 0.024
    u = (zwt - z) / max(0.05, zwt - zrr)
    arch = 0.024 * sin(u * pi)
    if st.get("coupe_suv") or st.get("fastback") or lay["body"] == "coupe":
        arch -= 0.042 * (u ** 1.7)
    elif st.get("high_roof"):
        arch += 0.032 * sin(u * pi)
    return yr + arch


def _side_section_x(lay, z):
    """Return (x_sill, x_lower, x_waist, x_belt) half-widths at z."""
    hw = lay["W"] * 0.5
    taper, flare = _taper_at(lay, z)
    sx = hw * taper
    if lay["is_boxy"]:
        return sx * 0.95, sx + flare, sx + flare, sx * 0.95
    return sx * 0.89, sx * 0.985 + flare, sx * 1.005 + flare * 0.75, sx * 0.91 + flare * 0.35


def _nose_z_at_x(lay, x):
    """Curved front nose outer surface profile z(x): center proud, corners swept smoothly to z_front."""
    hw = max(0.2, _side_section_x(lay, lay["L"] * 0.5 - lay["nose_sweep"])[2])
    u = _clamp(abs(x) / hw, 0.0, 1.0)
    return lay["L"] * 0.50 - (u * u) * lay["nose_sweep"]


def _tail_z_at_x(lay, x):
    """Curved rear fascia outer surface profile z(x): center proud, corners swept smoothly to z_rear."""
    hw = max(0.2, _side_section_x(lay, -lay["L"] * 0.5 + lay["tail_sweep"])[2])
    u = _clamp(abs(x) / hw, 0.0, 1.0)
    return -lay["L"] * 0.50 + (u * u) * lay["tail_sweep"]


def _nose_yaw_at_x(lay, x):
    hw = max(0.2, _side_section_x(lay, lay["L"] * 0.45)[2])
    dzdx = -2.0 * x * lay["nose_sweep"] / (hw * hw)
    return atan2(-dzdx, 1.0)


def _tail_yaw_at_x(lay, x):
    hw = max(0.2, _side_section_x(lay, -lay["L"] * 0.45)[2])
    dzdx = 2.0 * x * lay["tail_sweep"] / (hw * hw)
    return atan2(dzdx, 1.0)


def _make_side_panel(lay, sx, z_pts, y_lo_fn, y_hi_fn, thick=0.040, inset_ends=0.003):
    """Build watertight sculpted side body/door/quarter panel on side sx (+1 left, -1 right)."""
    secs = []
    nz = len(z_pts)
    for iz, z in enumerate(z_pts):
        y0 = y_lo_fn(z)
        y1 = max(y0 + 0.045, y_hi_fn(z))
        x0, x1, x2, x3 = _side_section_x(lay, z)
        tuck = inset_ends if (iz == 0 or iz == nz - 1) and nz >= 3 else 0.0
        x0 -= tuck
        x1 -= tuck
        x2 -= tuck
        x3 -= tuck
        ym1 = _lerp(y0, y1, 0.24)
        ym2 = _lerp(y0, y1, 0.66)
        ti = max(0.022, thick)
        pts = [
            (sx * max(0.05, x0 - ti), y0, z),
            (sx * x0, y0, z),
            (sx * x1, ym1, z),
            (sx * x2, ym2, z),
            (sx * x3, y1, z),
            (sx * max(0.05, x3 - ti), y1, z),
            (sx * max(0.05, x2 - ti * 1.15), _lerp(y0, y1, 0.55), z),
        ]
        secs.append(pts)
    return loft(secs, caps=True)


def _z_samples(z_hi, z_lo, lay):
    pts = [z_hi, z_lo]
    ar = lay["ar"]
    for wz in (lay["zf"], lay["zr"]):
        for off in (-1.02, -0.82, -0.45, 0.0, 0.45, 0.82, 1.02):
            zz = wz + off * ar
            if z_lo + 0.015 < zz < z_hi - 0.015:
                pts.append(zz)
    pts = sorted(set(pts), reverse=True)
    out = [pts[0]]
    for z in pts[1:]:
        if out[-1] - z >= 0.018:
            out.append(z)
    if out[-1] > z_lo + 0.008:
        out.append(z_lo)
    elif len(out) >= 2:
        out[-1] = z_lo
    if len(out) == 1:
        out.append(z_lo)
    return out


# ---------------------------------------------------------------------------
# Brand Grilles (47 distinct styles) & Lamps (19 distinct styles)
# ---------------------------------------------------------------------------

def _build_grille(b, lay, y_ctr, w_max, h_max):
    """Build brand-authentic front grille conforming to curved nose `z_nose(x)`."""
    gr = lay["st"].get("grille", "wide_slat")
    gw = w_max
    gh = h_max
    zf_0 = _nose_z_at_x(lay, 0.0)
    zf_c = zf_0 + 0.014

    def _curved_strip(w, h, y=y_ctr, z_rel=0.0, mat="plastic_black", thick=0.032):
        hw = w * 0.5
        xs = [hw * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
        b.add(solid_loft([
            [(x, y - h * 0.5, _nose_z_at_x(lay, x) + 0.014 + z_rel) for x in xs],
            [(x, y + h * 0.5, _nose_z_at_x(lay, x) + 0.014 + z_rel) for x in xs],
        ], thick=thick), mat)

    def _backing(w, h, y=y_ctr, z=zf_c - 0.008, mat="plastic_black"):
        _curved_strip(w, h, y=y, z_rel=(z - zf_c), mat=mat, thick=0.032)

    def _hbar(w, h, y=y_ctr, z_rel=0.0, mat="chrome", thick=0.014):
        _curved_strip(w, h, y=y, z_rel=z_rel, mat=mat, thick=thick)

    if gr == "vf_v":
        _backing(gw * 0.84, gh * 0.78)
        for sx in (1, -1):
            x_tip = sx * gw * 0.44
            b.add(sweep([(0.0, y_ctr - gh * 0.24, zf_c + 0.014), (x_tip, y_ctr + gh * 0.22, _nose_z_at_x(lay, x_tip) + 0.008)], 0.013, 6), "chrome")
        b.add(box(0.044, 0.055, 0.014), "chrome", M(0, y_ctr - gh * 0.12, zf_c + 0.016), flat=True)
    elif gr in ("bmw_kidney", "bmw_tall_kidney"):
        tall = (gr == "bmw_tall_kidney")
        kw = gw * 0.35
        kh = gh * (1.24 if tall else 0.84)
        ky = y_ctr - (gh * 0.10 if tall else 0.0)
        for sx in (1, -1):
            kx = sx * (kw * 0.56 + 0.016)
            kz = _nose_z_at_x(lay, kx) + 0.004
            kyaw = _nose_yaw_at_x(lay, kx)
            b.add(hs_bevel(box(kw + 0.028, kh + 0.028, 0.028), 0.008, 2), "chrome", M(kx, ky, kz, 0, kyaw))
            b.add(box(kw, kh, 0.034), "plastic_black", M(kx, ky, kz + 0.004, 0, kyaw), flat=True)
            for i in range(-2, 3):
                b.add(box(0.010, kh * 0.86, 0.014), "chrome", M(kx + i * kw * 0.17, ky, kz + 0.018, 0, kyaw), flat=True)
    elif gr in ("merc_star", "merc_classic", "merc_g", "panamericana", "maybach_vert"):
        _backing(gw * 0.84, gh * (1.02 if gr == "maybach_vert" else 0.84))
        _hbar(gw * 0.88, gh * (1.06 if gr == "maybach_vert" else 0.88), y_ctr, z_rel=-0.010, mat="chrome", thick=0.022)
        if gr in ("panamericana", "maybach_vert"):
            n_bars = 11 if gr == "maybach_vert" else 9
            for i in range(n_bars):
                bx = (i - (n_bars - 1) * 0.5) * (gw * 0.72 / n_bars)
                b.add(box(0.010, gh * 0.80, 0.014), "chrome", M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.026, 0, _nose_yaw_at_x(lay, bx)), flat=True)
        elif gr == "merc_classic":
            for k in range(3):
                _hbar(gw * 0.76, 0.012, y_ctr - gh * 0.24 + k * gh * 0.24, z_rel=0.012, mat="chrome")
            b.add(cyl(0.016, 0.016, 0.038, 10), "chrome", M(0, y_ctr + gh * 0.62, zf_c - 0.03))
        else:
            _hbar(gw * 0.76, 0.022, y_ctr, z_rel=0.012, mat="chrome")
            b.add(cyl(gh * 0.30, gh * 0.30, 0.020, 16), "chrome", M(0, y_ctr, zf_c + 0.016, pi / 2, 0, 0))
            for ang in (0, 2.094, 4.188):
                b.add(box(0.010, gh * 0.48, 0.010), "chrome", M(0, y_ctr, zf_c + 0.024, 0, 0, ang), flat=True)
    elif gr == "audi_single":
        _backing(gw * 0.90, gh * 1.12, y=y_ctr - gh * 0.08)
        _hbar(gw * 0.94, 0.016, y_ctr + gh * 0.44, z_rel=0.010, mat="chrome")
        _hbar(gw * 0.86, 0.015, y_ctr - gh * 0.62, z_rel=0.010, mat="chrome")
        for i in range(-1, 3):
            b.add(cyl(0.022, 0.022, 0.012, 12), "chrome", M((i - 0.5) * 0.034, y_ctr + gh * 0.18, zf_c + 0.018, pi / 2, 0, 0))
    elif gr == "kodo":
        _backing(gw * 0.90, gh * 1.00, y=y_ctr - gh * 0.06)
        for sx in (1, -1):
            x_m, x_e = sx * gw * 0.44, sx * gw * 0.56
            b.add(sweep([
                (0.0, y_ctr - gh * 0.46, zf_c + 0.016),
                (x_m, y_ctr - gh * 0.06, _nose_z_at_x(lay, x_m) + 0.012),
                (x_e, y_ctr + gh * 0.24, _nose_z_at_x(lay, x_e) + 0.008),
            ], 0.012, 6), "chrome")
        b.add(cyl(0.026, 0.026, 0.012, 12), "chrome", M(0, y_ctr + gh * 0.12, zf_c + 0.016, pi / 2, 0, 0))
    elif gr == "dynamic_shield":
        _backing(gw * 0.78, gh * 0.96)
        for sx in (1, -1):
            x_o, x_i = sx * gw * 0.50, sx * gw * 0.34
            b.add(sweep([
                (x_o, y_ctr + gh * 0.34, _nose_z_at_x(lay, x_o) + 0.010),
                (x_i, y_ctr, _nose_z_at_x(lay, x_i) + 0.014),
                (x_o, y_ctr - gh * 0.40, _nose_z_at_x(lay, x_o) + 0.010),
            ], 0.016, 6), "chrome")
        for k in range(3):
            _hbar(gw * 0.66, 0.012, y_ctr - gh * 0.24 + k * gh * 0.24, z_rel=0.014, mat="alu")
    elif gr == "tiger_nose":
        _backing(gw * 0.86, gh * 0.76)
        _hbar(gw * 0.88, 0.014, y_ctr + gh * 0.36, z_rel=0.012, mat="chrome")
        _hbar(gw * 0.88, 0.014, y_ctr - gh * 0.36, z_rel=0.012, mat="chrome")
    elif gr == "peugeot_fang":
        _backing(gw * 0.88, gh * 0.92)
        for k in range(8):
            bx = (k - 3.5) * gw * 0.092
            for row in (-1, 0, 1):
                b.add(box(0.020, 0.012, 0.012), "chrome", M(bx, y_ctr + row * gh * 0.24, _nose_z_at_x(lay, bx) + 0.014, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "peugeot_smile":
        _backing(gw * 0.90, gh * 0.86, y=y_ctr - gh * 0.12)
        _hbar(gw * 0.86, 0.014, y_ctr - gh * 0.12, z_rel=0.014, mat="chrome")
    elif gr == "citroen_chev":
        _backing(gw * 0.78, gh * 0.64)
        for k in (-0.14, 0.14):
            for sx in (1, -1):
                x_e = sx * gw * 0.48
                b.add(sweep([
                    (0.0, y_ctr + gh * (k + 0.14), zf_c + 0.016),
                    (sx * gw * 0.14, y_ctr + gh * k, zf_c + 0.014),
                    (x_e, y_ctr + gh * k, _nose_z_at_x(lay, x_e) + 0.010),
                ], 0.010, 6), "chrome")
    elif gr == "renault_dia":
        _backing(gw * 0.86, gh * 0.70)
        b.add(box(0.062, 0.084, 0.020), "chrome", M(0, y_ctr + gh * 0.04, zf_c + 0.016, 0, 0, pi / 4), flat=True)
    elif gr == "skoda_vert":
        _backing(gw * 0.82, gh * 0.84)
        _hbar(gw * 0.86, gh * 0.88, y_ctr, z_rel=-0.010, mat="chrome", thick=0.020)
        for i in range(-4, 5):
            bx = i * gw * 0.086
            b.add(box(0.012, gh * 0.76, 0.014), "plastic_black", M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.028, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "vw_bar":
        _backing(gw * 0.90, gh * 0.62)
        for k in range(3):
            _hbar(gw * 0.88, 0.010, y_ctr - gh * 0.18 + k * gh * 0.18, z_rel=0.014, mat="chrome")
        b.add(cyl(0.040, 0.040, 0.016, 14), "chrome", M(0, y_ctr, zf_c + 0.018, pi / 2, 0, 0))
    elif gr == "honda_wing":
        _backing(gw * 0.84, gh * 0.70)
        _hbar(gw * 0.96, 0.034, y_ctr + gh * 0.24, z_rel=0.014, mat="chrome", thick=0.018)
        b.add(box(0.058, 0.048, 0.016), "chrome", M(0, y_ctr + gh * 0.06, zf_c + 0.018), flat=True)
    elif gr == "v_motion":
        _backing(gw * 0.84, gh * 0.88)
        for sx in (1, -1):
            x_e = sx * gw * 0.42
            b.add(sweep([(0.0, y_ctr - gh * 0.34, zf_c + 0.014), (x_e, y_ctr + gh * 0.36, _nose_z_at_x(lay, x_e) + 0.010)], 0.015, 6), "chrome")
        b.add(cyl(0.034, 0.034, 0.014, 12), "chrome", M(0, y_ctr + gh * 0.06, zf_c + 0.018, pi / 2, 0, 0))
    elif gr == "chevy_split":
        _backing(gw * 0.86, gh * 0.88)
        _hbar(gw * 0.90, gh * 0.22, y_ctr, z_rel=0.008, mat="paint", thick=0.024)
        b.add(box(0.10, 0.030, 0.016), "gold_leaf", M(0, y_ctr, zf_c + 0.022), flat=True)
    elif gr == "three_slot":
        for sx, wx, hh in ((0, gw * 0.24, gh * 0.70), (1, gw * 0.24, gh * 0.56), (-1, gw * 0.24, gh * 0.56)):
            cx = sx * gw * 0.31
            cz = _nose_z_at_x(lay, cx) + 0.004
            b.add(hs_bevel(box(wx + 0.020, hh + 0.020, 0.024), 0.006, 2), "chrome", M(cx, y_ctr, cz, 0, _nose_yaw_at_x(lay, cx)))
            b.add(box(wx, hh, 0.030), "plastic_black", M(cx, y_ctr, cz + 0.004, 0, _nose_yaw_at_x(lay, cx)), flat=True)
    elif gr == "ford_c":
        _backing(gw * 0.92, gh * 1.00)
        _hbar(gw * 0.94, 0.038, y_ctr, z_rel=0.014, mat="steel_dark", thick=0.018)
        b.add(box(0.105, 0.044, 0.016), "sign_blue", M(0, y_ctr, zf_c + 0.024), flat=True)
    elif gr == "rr_pantheon":
        _backing(gw * 0.68, gh * 1.38, y=y_ctr + gh * 0.14, mat="chrome")
        for i in range(-4, 5):
            bx = i * gw * 0.072
            b.add(box(0.014, gh * 1.28, 0.016), "chrome", M(bx, y_ctr + gh * 0.14, _nose_z_at_x(lay, bx) + 0.030), flat=True)
        b.add(box(0.026, 0.060, 0.026), "chrome", M(0, y_ctr + gh * 0.92, zf_c - 0.02), flat=True)
    elif gr == "bentley_mesh":
        _backing(gw * 0.82, gh * 1.04, mat="chrome")
        _hbar(gw * 0.76, gh * 0.94, y_ctr, z_rel=0.010, mat="steel_dark", thick=0.022)
        b.add(box(0.016, gh * 0.94, 0.018), "chrome", M(0, y_ctr, zf_c + 0.016), flat=True)
    elif gr == "maserati_trident":
        _backing(gw * 0.84, gh * 0.92)
        for i in range(-4, 5):
            bx = i * gw * 0.090
            b.add(box(0.012, gh * 0.82, 0.016), "chrome", M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.028, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr in ("porsche_low", "ferrari_wide", "lambo_y"):
        _backing(gw * 0.94, gh * 0.56, y=y_ctr - gh * 0.24)
        if gr == "lambo_y":
            for sx in (1, -1):
                lx_y = sx * gw * 0.36
                b.add(box(gw * 0.24, 0.024, 0.018), "plastic_black", M(lx_y, y_ctr - gh * 0.16, _nose_z_at_x(lay, lx_y) + 0.012, 0, _nose_yaw_at_x(lay, lx_y), sx * 0.42), flat=True)
    elif gr in ("uaz_slat", "vert_slat"):
        _backing(gw * 0.84, gh * 0.88, mat="paint" if gr == "uaz_slat" else "plastic_black")
        n_sl = 7 if gr == "uaz_slat" else 6
        for i in range(n_sl):
            bx = (i - (n_sl - 1) * 0.5) * (gw * 0.72 / n_sl)
            b.add(box(0.022, gh * 0.72, 0.016), "plastic_black" if gr == "uaz_slat" else "chrome", M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.028, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "corrugated_flat":
        _backing(gw * 0.80, gh * 0.76, mat="paint")
        for k in range(5):
            _hbar(gw * 0.70, 0.012, y_ctr - gh * 0.26 + k * gh * 0.13, z_rel=0.014, mat="steel_dark")
    elif gr == "ev_pixel":
        _backing(gw * 0.90, gh * 0.58)
        for i in range(-5, 6):
            bx = i * gw * 0.080
            b.add(box(0.030, 0.022, 0.014), "led_drl", M(bx, y_ctr + gh * 0.16, _nose_z_at_x(lay, bx) + 0.018, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "param_jewel":
        _backing(gw * 0.94, gh * 0.94)
        for row in (-1, 0, 1):
            for col in range(-4, 5):
                bx = col * gw * 0.095
                b.add(box(0.042, 0.026, 0.014), "chrome_dark", M(bx, y_ctr + row * gh * 0.24, _nose_z_at_x(lay, bx) + 0.018, 0, _nose_yaw_at_x(lay, bx), 0.4), flat=True)
    elif gr == "byd_bar":
        _backing(gw * 0.82, gh * 0.54, y=y_ctr - gh * 0.10)
        _hbar(gw * 0.96, 0.038, y_ctr + gh * 0.20, z_rel=0.014, mat="alu", thick=0.018)
    elif gr == "chrome_shield":
        _backing(gw * 0.94, gh * 1.30, y=y_ctr - gh * 0.14, mat="chrome")
        for row in range(4):
            for col in range(-3, 4):
                bx = col * gw * 0.12
                b.add(box(0.054, 0.032, 0.016), "steel_dark", M(bx, y_ctr + gh * 0.34 - row * gh * 0.26, _nose_z_at_x(lay, bx) + 0.030, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "vintage_chrome":
        _backing(gw * 0.94, gh * 0.84, mat="chrome")
        for i in range(-5, 6):
            bx = i * gw * 0.080
            b.add(box(0.022, gh * 0.70, 0.020), "chrome", M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.030, 0, _nose_yaw_at_x(lay, bx)), flat=True)
        _hbar(gw * 0.96, 0.022, y_ctr, z_rel=0.018, mat="chrome")
    elif gr in ("mini_oval", "round", "aston_oval"):
        _backing(gw * 0.82, gh * 0.80)
        _hbar(gw * 0.86, gh * 0.84, y_ctr, z_rel=-0.010, mat="chrome", thick=0.020)
        _hbar(gw * 0.76, 0.014, y_ctr, z_rel=0.014, mat="alu")
    else:
        _backing(gw * 0.88, gh * (1.02 if gr in ("trapezoid", "cascading", "hex_bar") else 0.82))
        n_sl = 4 if gr == "wide_slat" else 3
        for k in range(n_sl):
            _hbar(gw * 0.80, 0.014, y_ctr - gh * 0.24 + k * gh * 0.24, z_rel=0.014, mat=("chrome" if k == n_sl // 2 else "steel_dark"))


def _build_headlamps(b, lay, y_lamp):
    """Build brand-authentic curved wrap-around front headlights (0.28–0.34m) and LED DRLs."""
    lm = lay["st"].get("lamps", "sharp")
    W = lay["W"]
    lw = _clamp(W * 0.175, 0.28, 0.34)
    xf_lim = _side_section_x(lay, lay["L"] * 0.50 - lay["nose_sweep"])[2] - 0.025
    lx = W * 0.340

    def _curved_lamp(x0, x1, y, h, z_rel=0.0, mat="plastic_black", thick=0.026):
        xs = [_lerp(x0, x1, k / 3.0) for k in range(4)]
        b.add(solid_loft([
            [(x, y - h * 0.5, _nose_z_at_x(lay, x) + z_rel) for x in xs],
            [(x, y + h * 0.5, _nose_z_at_x(lay, x) + z_rel) for x in xs],
        ], thick=thick), mat)

    for sx in (1, -1):
        x_out_abs = min(xf_lim, lx + lw * 0.5)
        x_in_abs = max(xf_lim * 0.44, x_out_abs - lw)
        xi = sx * x_in_abs
        xo = sx * x_out_abs
        cx = 0.5 * (xi + xo)
        cz = _nose_z_at_x(lay, cx)
        yaw = _nose_yaw_at_x(lay, cx)

        if lm in ("round", "round_pod", "round_frog", "quad_round"):
            r_out = 0.082 if lm == "round_frog" else 0.068
            if lm == "quad_round":
                for off, rr in ((-0.055, 0.058), (0.062, 0.048)):
                    px = cx + sx * off
                    pz = _nose_z_at_x(lay, px)
                    pyaw = _nose_yaw_at_x(lay, px)
                    b.add(cyl(rr + 0.010, rr + 0.010, 0.028, 14), "chrome", M(px, y_lamp, pz - 0.006, pi / 2, pyaw, 0))
                    b.add(cyl(rr, rr, 0.020, 14), "glass_lamp", M(px, y_lamp, pz + 0.006, pi / 2, pyaw, 0))
            else:
                b.add(cyl(r_out + 0.012, r_out + 0.012, 0.032, 16), "chrome" if lm != "round_frog" else "plastic_black", M(cx, y_lamp, cz - 0.006, pi / 2, yaw, 0))
                b.add(cyl(r_out, r_out, 0.022, 16), "glass_lamp", M(cx, y_lamp, cz + 0.006, pi / 2, yaw, 0))
                b.add(cyl(0.020, 0.020, 0.016, 8), "lens_amber", M(xo - sx * 0.02, y_lamp - 0.040, _nose_z_at_x(lay, xo - sx * 0.02) - 0.004, pi / 2, yaw * 1.3, 0))
        elif lm == "vf_wing":
            _curved_lamp(xi, xo, y_lamp - 0.025, 0.056, z_rel=0.002, mat="plastic_black", thick=0.026)
            _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.92), y_lamp - 0.025, 0.034, z_rel=0.012, mat="glass_lamp", thick=0.014)
            b.add(sweep([(0.0, y_lamp - 0.012, _nose_z_at_x(lay, 0.0) + 0.016), (xo, y_lamp + 0.042, _nose_z_at_x(lay, xo) + 0.010)], 0.010, 6), "led_drl")
        elif lm == "vf3_block":
            _curved_lamp(xi, xo, y_lamp, 0.132, z_rel=0.002, mat="plastic_black", thick=0.028)
            _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.92), y_lamp + 0.024, 0.048, z_rel=0.012, mat="glass_lamp", thick=0.014)
            _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.92), y_lamp - 0.024, 0.024, z_rel=0.014, mat="led_drl", thick=0.012)
        elif lm == "split_drl":
            _curved_lamp(xi, xo, y_lamp + 0.048, 0.028, z_rel=0.010, mat="led_drl", thick=0.018)
            _curved_lamp(_lerp(xi, xo, 0.15), _lerp(xi, xo, 0.88), y_lamp - 0.088, 0.090, z_rel=0.004, mat="plastic_black", thick=0.028)
            _curved_lamp(_lerp(xi, xo, 0.22), _lerp(xi, xo, 0.80), y_lamp - 0.088, 0.064, z_rel=0.014, mat="glass_lamp", thick=0.014)
        elif lm == "c_clamp":
            _curved_lamp(xi, xo, y_lamp, 0.122, z_rel=0.002, mat="plastic_black", thick=0.028)
            _curved_lamp(_lerp(xi, xo, 0.10), _lerp(xi, xo, 0.82), y_lamp, 0.084, z_rel=0.012, mat="glass_lamp", thick=0.014)
            zo = _nose_z_at_x(lay, xo - sx * 0.01) + 0.012
            zi = _nose_z_at_x(lay, xi + sx * 0.04) + 0.014
            b.add(sweep([(xi + sx * 0.04, y_lamp + 0.062, zi), (xo - sx * 0.01, y_lamp + 0.062, zo), (xo - sx * 0.01, y_lamp - 0.062, zo), (xi + sx * 0.04, y_lamp - 0.062, zi)], 0.010, 6), "led_drl")
        elif lm == "fang_drl":
            _curved_lamp(xi, xo, y_lamp + 0.02, 0.066, z_rel=0.002, mat="plastic_black", thick=0.026)
            _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.92), y_lamp + 0.02, 0.042, z_rel=0.012, mat="glass_lamp", thick=0.014)
            b.add(sweep([(xo - sx * 0.04, y_lamp + 0.01, _nose_z_at_x(lay, xo - sx * 0.04) + 0.014), (xo - sx * 0.03, y_lamp - 0.16, _nose_z_at_x(lay, xo - sx * 0.03) + 0.016)], 0.009, 6), "led_drl")
        elif lm == "tri_bar":
            _curved_lamp(xi, xo, y_lamp, 0.072, z_rel=0.002, mat="plastic_black", thick=0.028)
            for k in range(3):
                px = _lerp(xi, xo, 0.25 + k * 0.25)
                b.add(box(0.018, 0.052, 0.018), "led_drl", M(px, y_lamp, _nose_z_at_x(lay, px) + 0.014, 0, _nose_yaw_at_x(lay, px), -sx * 0.25), flat=True)
        elif lm == "pixel_rect":
            _curved_lamp(xi, xo, y_lamp, 0.074, z_rel=0.002, mat="plastic_black", thick=0.026)
            for k in (-0.065, 0.065):
                px = cx + sx * k
                b.add(box(0.078, 0.044, 0.016), "led_drl", M(px, y_lamp, _nose_z_at_x(lay, px) + 0.012, 0, _nose_yaw_at_x(lay, px)), flat=True)
        elif lm in ("lightbar_drl", "z_drl", "boomerang", "param_drl"):
            _curved_lamp(xi, xo, y_lamp - 0.036, 0.068, z_rel=0.002, mat="plastic_black", thick=0.026)
            _curved_lamp(_lerp(xi, xo, 0.10), _lerp(xi, xo, 0.88), y_lamp - 0.036, 0.046, z_rel=0.012, mat="glass_lamp", thick=0.014)
            _curved_lamp(xi, xo, y_lamp + 0.042, 0.022, z_rel=0.012, mat="led_drl", thick=0.014)
        else:
            hh = 0.082 if lm == "rect" else 0.064 if lm in ("angular", "porsche_oval") else 0.054
            _curved_lamp(xi, xo, y_lamp, hh + 0.022, z_rel=0.002, mat="plastic_black", thick=0.028)
            b.add(cyl(hh * 0.34, hh * 0.34, 0.018, 12), "chrome", M(cx - sx * 0.02, y_lamp, cz + 0.010, pi / 2, yaw, 0))
            _curved_lamp(_lerp(xi, xo, 0.06), _lerp(xi, xo, 0.82), y_lamp, hh * 0.68, z_rel=0.012, mat="glass_lamp", thick=0.014)
            _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.84), y_lamp - hh * 0.34, 0.013, z_rel=0.016, mat="led_drl", thick=0.010)
            _curved_lamp(_lerp(xi, xo, 0.82), xo, y_lamp, hh * 0.56, z_rel=0.010, mat="lens_amber", thick=0.014)

    if lm == "lightbar_drl":
        _curved_lamp(-W * 0.35, W * 0.35, y_lamp + 0.042, 0.018, z_rel=0.014, mat="led_drl", thick=0.012)


def _build_taillights(b, lay, y_tail):
    """Build crisp curved wrap-around rear taillights, full-width lightbars, reflectors, and exhausts."""
    st = lay["st"]
    W = lay["W"]
    lm = st.get("lamps", "sharp")
    gr = st.get("grille", "")
    body = lay["body"]
    lx = W * 0.345 if body != "pickup" else W * 0.425

    for sx in (1, -1):
        cx = sx * lx
        cz = max(-lay["L"] * 0.5 + lay["tail_sweep"] + 0.010, _tail_z_at_x(lay, cx) + 0.014)
        yaw = _tail_yaw_at_x(lay, cx)
        if body == "pickup" or lm == "c_clamp":
            b.add(hs_bevel(box(0.090, 0.21, 0.040), 0.008, 2), "lens_red", M(cx, y_tail, cz + 0.006, 0, yaw))
            b.add(box(0.062, 0.044, 0.018), "glass_lamp", M(cx, y_tail - 0.04, cz - 0.008, 0, yaw), flat=True)
        elif lm == "tri_bar":
            for k in range(3):
                b.add(box(0.036, 0.10, 0.026), "lens_red", M(sx * (lx - 0.05 + k * 0.05), y_tail, cz + 0.002, 0, yaw), flat=True)
        elif lm == "pixel_rect":
            b.add(hs_bevel(box(0.23, 0.070, 0.030), 0.006, 2), "plastic_black", M(cx, y_tail, cz + 0.004, 0, yaw))
            for k in (-0.052, 0.052):
                b.add(box(0.068, 0.042, 0.016), "lens_red", M(cx + sx * k, y_tail, cz - 0.006, 0, yaw), flat=True)
        else:
            b.add(hs_bevel(box(0.23, 0.084, 0.036), 0.009, 2), "lens_red", M(cx, y_tail, cz + 0.006, 0, yaw))
            b.add(box(0.10, 0.018, 0.016), "glass_lamp", M(cx - sx * 0.02, y_tail, cz - 0.006, 0, yaw), flat=True)
            b.add(box(0.052, 0.028, 0.020), "lens_amber", M(cx + sx * 0.062, y_tail - 0.02, cz + 0.010, 0, yaw * 1.2), flat=True)
        b.add(box(0.105, 0.024, 0.016), "lens_red", M(sx * W * 0.31, lay["h0"] + 0.11, _tail_z_at_x(lay, sx * W * 0.31) - 0.006, 0, yaw), flat=True)

    if lm == "vf_wing" or gr in ("porsche_low", "byd_bar") or st.get("aero_ev"):
        b.add(box(W * 0.64, 0.020, 0.016), "lens_red", M(0, y_tail, _tail_z_at_x(lay, 0.0) - 0.004), flat=True)

    if not lay["is_ev"]:
        if st.get("quad_exhaust") or body == "supercar":
            exs = (-W * 0.29, -W * 0.21, W * 0.21, W * 0.29)
        elif body in ("suv", "coupe", "sedan") and W >= 1.80:
            exs = (-W * 0.27, W * 0.27)
        else:
            exs = (-W * 0.26,)
        for ex in exs:
            b.add(cyl(0.025, 0.025, 0.11, 10), "chrome", M(ex, lay["h0"] + 0.045, _tail_z_at_x(lay, ex) - 0.006, pi / 2, 0, 0))


# ---------------------------------------------------------------------------
# Body Shell, Curved Front/Rear Fascias, Greenhouse & Hollow Trunk/Bed/Engine
# ---------------------------------------------------------------------------

def _build_arch_flare_ribbon(b, sx, wz, ar, rw, h0, x_outer, w_rad=0.032, thick=0.026):
    """Build crisp flat-profiled stamped automotive fender flare ribbon around wheel arch."""
    secs = []
    for k in range(11):
        a = 0.05 + (pi - 0.10) * k / 10
        yy = max(h0 + 0.018, rw + sin(a) * ar)
        zz = wz + cos(a) * ar
        # Inner edge sits against body side; outer edge flares cleanly outward
        x_in = sx * (x_outer - 0.012)
        x_out = sx * (x_outer + thick)
        ny = sin(a) * w_rad
        nz = cos(a) * w_rad
        secs.append([
            (x_in, yy - ny * 0.2, zz - nz * 0.2),
            (x_out, yy - ny * 0.1, zz - nz * 0.1),
            (x_out, yy + ny, zz + nz),
            (x_in, yy + ny * 1.1, zz + nz * 1.1),
        ])
    b.add(loft(secs, caps=True), "plastic_black")


def _build_body_shell(B, lay):
    """Build monocoque lower tub, fenders, curved nose & hood, wide pillars, roof, rear quarters, and hollow cargo/trunk/engine aperture."""
    L, W, H = lay["L"], lay["W"], lay["H"]
    st = lay["st"]
    body = lay["body"]
    zf, zr, ar = lay["zf"], lay["zr"], lay["ar"]
    h0, y_door0 = lay["h0"], lay["y_door0"]
    gap = lay["gap"]

    b = B.part("body", ground=True)
    g = B.part("glass")
    it = B.part("interior")

    z_front = L * 0.50 - lay["nose_sweep"]
    z_rear = -L * 0.50 + lay["tail_sweep"]
    x_trunk_half = _clamp(W * 0.34, 0.46, 0.64)

    # 1. Underbody chassis pan (stays strictly below interior floor_y)
    b.add(box(W * 0.78, max(0.032, lay["floor_y"] - h0), L * 0.84), "steel_dark", M(0, (h0 + lay["floor_y"]) * 0.5, 0), flat=True)

    # 2. Wheelhouse inner arch liners (strictly inside outer fender height) + stamped fender flares
    for wz in (zf, zr):
        ymin = h0 + 0.012
        ar_in = ar - 0.010
        for sx in (1, -1):
            x_out = sx * (W * 0.5 - 0.022)
            x_in = sx * (W * 0.5 - max(0.24, lay["tw"] + 0.07))
            secs = []
            for k in range(11):
                a = -0.10 + (pi + 0.20) * k / 10
                yy = max(ymin, lay["rw"] + sin(a) * ar_in)
                zz = wz + cos(a) * ar_in
                secs.append((yy, zz))
            V, F = [], []
            for yy, zz in secs:
                y_top_l = min(lay["rw"] + ar_in + 0.016, yy + 0.026)
                V.extend([(x_out, yy, zz), (x_in, yy, zz), (x_in, y_top_l, zz), (x_out, y_top_l, zz)])
            for k in range(10):
                b0, b1 = k * 4, (k + 1) * 4
                for i in range(4):
                    i2 = (i + 1) % 4
                    q = (b0 + i, b1 + i, b1 + i2, b0 + i2)
                    F.append(q if sx < 0 else q[::-1])
            F.extend([(0, 1, 2, 3)[::sx], (40, 43, 42, 41)[::sx]])
            b.add((V, F), "plastic_black", flat=True)
            b.add(box(0.022, ar_in * 0.84, ar_in * 1.80), "plastic_black", M(x_in, (ymin + lay["rw"] + ar_in) * 0.5, wz), flat=True)

            if body in ("suv", "mini_suv", "pickup", "crossover") or st.get("jeep_fender"):
                _build_arch_flare_ribbon(
                    b, sx, wz, ar, lay["rw"], h0,
                    W * 0.5,
                    w_rad=0.042 if body == "mini_suv" else 0.032,
                    thick=0.026 if body != "mini_suv" else 0.032,
                )

    # 3. Continuous Rocker Sills from front wheel arch to rear wheel arch (zero bottom gap!)
    z_sill_1 = zf - ar * 0.42
    z_sill_0 = zr + ar * 0.42
    if z_sill_1 - z_sill_0 > 0.25:
        zs_sill = _z_samples(z_sill_1, z_sill_0, lay)
        sill_mat = "plastic_black" if body in ("suv", "mini_suv", "pickup", "jeep_open") else "paint"
        sill_tint = 0 if sill_mat == "plastic_black" else 1
        for sx in (1, -1):
            b.add(
                _make_side_panel(lay, sx, zs_sill, lambda z: max(h0, _arch_y(lay, z) - 0.055), lambda z: max(h0 + 0.055, y_door0 - gap * 0.7), thick=0.078),
                sill_mat, tint=sill_tint,
            )
            # Inner dark threshold step
            b.add(box(0.072, 0.024, (lay["z_df1"] - lay["z_door_end"]) * 0.96), "plastic_black", M(sx * (W * 0.5 - 0.075), y_door0 - 0.010, (lay["z_df1"] + lay["z_door_end"]) * 0.5), flat=True)
            # Rugged SUV/pickup side step tucked cleanly to rocker sill
            if st.get("side_step"):
                step_l = max(0.65, (lay["z_df1"] - lay["z_door_end"]) * 0.88)
                step_z = (lay["z_df1"] + lay["z_door_end"]) * 0.5
                b.add(box(0.11, 0.032, step_l), "plastic_black", M(sx * (W * 0.5 - 0.015), h0 + 0.022, step_z), flat=True)
                b.add(box(0.055, 0.010, step_l * 0.94), "alu", M(sx * (W * 0.5 + 0.005), h0 + 0.040, step_z), flat=True)

    # 4. Front Fenders, Curved Sculpted Nose Cone, Hood Bonnet & Fascia
    z_fend_0 = lay["z_df1"] + gap
    if z_front - z_fend_0 > 0.06:
        zs_f = _z_samples(z_front, z_fend_0, lay)
        for sx in (1, -1):
            b.add(
                _make_side_panel(
                    lay, sx, zs_f,
                    lambda z: max(h0 + (0.045 if z > zf + ar * 0.78 else 0.0), _arch_y(lay, z)),
                    lambda z: _belt_y_at(lay, z),
                    thick=0.055,
                ),
                "paint", tint=1,
            )
    for sx in (1, -1):
        xf_j = _side_section_x(lay, lay["z_df1"])[3] - 0.038
        b.add(box(0.032, lay["y_belt"] - y_door0, 0.036), "plastic_black", M(sx * xf_j, (y_door0 + lay["y_belt"]) * 0.5, lay["z_df1"] + 0.008), flat=True)

    # Smooth curved Front Hood + Nose Fascia Cone (centered 19mm behind _nose_z_at_x so grilles/lamps sit proud!)
    z_hs = [z_front - k * (z_front - lay["z_cowl"]) / 4.0 for k in range(5)]
    h_grid = []
    for iz, zz in enumerate(z_hs):
        xb = _side_section_x(lay, zz)[3] - 0.010
        yb = _belt_y_at(lay, zz)
        crown = 0.028 * sin(_clamp((z_front - zz) / max(0.1, z_front - lay["z_cowl"]), 0.0, 1.0) * pi)
        row = []
        for fx in (-1.0, -0.55, 0.0, 0.55, 1.0):
            px = xb * fx
            pz = _nose_z_at_x(lay, px) - 0.018 if iz == 0 else zz
            py = yb + (crown + 0.012 if abs(fx) < 0.1 else crown * 0.85 if abs(fx) < 0.7 else 0.0)
            row.append((px, py, pz))
        h_grid.append(row)
    b.add(solid_loft(h_grid, thick=0.028), "paint", tint=1)

    if st.get("hood_scoop"):
        zm_h = (z_front + lay["z_cowl"]) * 0.52
        b.add(hs_bevel(box(0.38, 0.050, 0.32), 0.012, 2), "paint", M(0, _belt_y_at(lay, zm_h) + 0.028, zm_h), tint=1)
        b.add(box(0.28, 0.028, 0.020), "plastic_black", M(0, _belt_y_at(lay, zm_h) + 0.024, zm_h + 0.15), flat=True)

    # Curved wrap-around Front Nose Fascia + Chin Bumper matching fender x0..x3 widths with ZERO corner ears!
    nx_pts = [-1.0, -0.72, -0.38, 0.0, 0.38, 0.72, 1.0]
    xf0, xf1, xf2, xf3 = _side_section_x(lay, z_front)
    y_no = lay["y_nose"]
    nose_grid = []
    for lvl_t, x_lvl, y_floor_off, z_off in (
        (1.0, xf3 - 0.018, 0.0, -0.022),        # hood leading edge
        (0.66, xf2 - 0.018, 0.0, -0.016),       # upper grille plane (outer face sits cleanly at _nose_z_at_x)
        (0.24, xf1 - 0.022, 0.0, -0.014),       # bumper beam
        (0.0, xf0 - 0.030, 0.065, -0.042),      # tucked lower chin valance
    ):
        row = []
        for fx in nx_pts:
            px = x_lvl * fx
            pz = _nose_z_at_x(lay, px) + z_off
            py = _lerp(h0 + y_floor_off, y_no - 0.012 * (fx * fx), lvl_t)
            row.append((px, py, pz))
        nose_grid.append(row)
    b.add(solid_loft(nose_grid, thick=0.032), "paint", tint=1)

    # Lower air-dam intake + dark chin splitter + corner fog pods
    chin_grid = [
        [((xf0 - 0.026) * fx, h0 + 0.042, _nose_z_at_x(lay, (xf0 - 0.026) * fx) + 0.002) for fx in nx_pts],
        [((xf1 - 0.026) * fx, h0 + 0.120, _nose_z_at_x(lay, (xf1 - 0.026) * fx) + 0.006) for fx in nx_pts],
    ]
    b.add(solid_loft(chin_grid, thick=0.026), "chrome" if st.get("chrome_bumper") else "plastic_black")
    aw = W * 0.37
    air_xs = [aw * fx for fx in (-1.0, -0.55, 0.0, 0.55, 1.0)]
    air_grid = [
        [(ax, h0 + 0.092, _nose_z_at_x(lay, ax) + 0.002) for ax in air_xs],
        [(ax, h0 + 0.178, _nose_z_at_x(lay, ax) + 0.002) for ax in air_xs],
    ]
    b.add(solid_loft(air_grid, thick=0.024), "plastic_black")
    for sx in (1, -1):
        fx_fog = sx * W * 0.31
        fz_fog = _nose_z_at_x(lay, fx_fog) + 0.002
        fyaw = _nose_yaw_at_x(lay, fx_fog)
        b.add(box(0.085, 0.055, 0.024), "plastic_black", M(fx_fog, h0 + 0.140, fz_fog, 0, fyaw), flat=True)
        b.add(cyl(0.020, 0.020, 0.016, 10), "glass_lamp", M(fx_fog, h0 + 0.140, fz_fog + 0.010, pi / 2, fyaw, 0))

    # Front grille & headlamps cleanly proud of outer nose surface
    gr_y = _lerp(h0 + 0.16, y_no - 0.04, 0.58)
    gr_h = _clamp((y_no - h0) * 0.48, 0.16, 0.30)
    _build_grille(b, lay, gr_y, xf2 * 1.02, gr_h)
    _build_headlamps(b, lay, y_no - 0.072)

    # Front license plate
    pf_y, pf_z = h0 + 0.140, _nose_z_at_x(lay, 0.0) + 0.040
    b.add(box(0.53, 0.12, 0.016), "plastic_black", M(0, pf_y, pf_z - 0.008), flat=True)
    B.plate("F", (0.0, pf_y, pf_z + 0.004), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))

    # Windshield cowl & wipers
    w_cowl = _side_section_x(lay, lay["z_cowl"])[3] * 1.76
    y_cowl = _belt_y_at(lay, lay["z_cowl"])
    b.add(box(w_cowl, 0.034, 0.075), "plastic_black", M(0, y_cowl + 0.004, lay["z_cowl"] + 0.02), flat=True)
    for wx_off in (-0.22, 0.22):
        b.add(box(0.36, 0.012, 0.014), "rubber", M(wx_off, y_cowl + 0.026, lay["z_cowl"] + 0.01, 0, 0, 0.10), flat=True)

    # 5. Greenhouse: Windshield, Wide Sculpted A/B/C/D Pillars, Cantrails & Crowned Roof
    zc, zwt, zrr = lay["z_cowl"], lay["z_ws_top"], lay["z_roof_rear"]
    rb = lay["roof_band"]
    xc_bot = _side_section_x(lay, zc)[3] - 0.016
    xc_top = _roof_x_at(lay, zwt)
    yc_top = _roof_y_at(lay, zwt)

    if rb > 0.0:
        u_w = _clamp(1.0 - rb / max(0.28, yc_top - y_cowl), 0.50, 0.90)
        z_wt_win = _lerp(zc, zwt, u_w)
        y_wt_win = _lerp(y_cowl, yc_top, u_w)
        x_wt_win = _lerp(xc_bot, xc_top, u_w)
        ws_grid = [
            [(-xc_bot + 0.05, y_cowl + 0.012, zc), (0.0, y_cowl + 0.026, zc + 0.03), (xc_bot - 0.05, y_cowl + 0.012, zc)],
            [(-x_wt_win + 0.05, y_wt_win - 0.004, z_wt_win), (0.0, y_wt_win + 0.014, z_wt_win + 0.025), (x_wt_win - 0.05, y_wt_win - 0.004, z_wt_win)],
        ]
        g.add(solid_loft(ws_grid, thick=0.008), "glass")
        brow_grid = [
            [(-x_wt_win + 0.02, y_wt_win - 0.004, z_wt_win), (0.0, y_wt_win + 0.014, z_wt_win + 0.025), (x_wt_win - 0.02, y_wt_win - 0.004, z_wt_win)],
            [(-xc_top + 0.02, yc_top - 0.006, zwt), (0.0, yc_top + 0.018, zwt + 0.020), (xc_top - 0.02, yc_top - 0.006, zwt)],
        ]
        b.add(solid_loft(brow_grid, thick=0.034), "paint", tint=1)
    else:
        ws_grid = [
            [(-xc_bot + 0.05, y_cowl + 0.012, zc), (0.0, y_cowl + 0.026, zc + 0.03), (xc_bot - 0.05, y_cowl + 0.012, zc)],
            [(-xc_top + 0.05, yc_top - 0.006, zwt), (0.0, yc_top + 0.012, zwt + 0.025), (xc_top - 0.05, yc_top - 0.006, zwt)],
        ]
        g.add(solid_loft(ws_grid, thick=0.008), "glass")

    # Wide swept A-pillars + top windshield header
    for sx in (1, -1):
        b.add(loft([
            [(sx * (xc_bot - 0.074), y_cowl - 0.012, zc + 0.032), (sx * xc_bot, y_cowl - 0.012, zc - 0.052),
             (sx * xc_bot, y_cowl + 0.044, zc - 0.052), (sx * (xc_bot - 0.074), y_cowl + 0.044, zc + 0.032)],
            [(sx * (xc_top - 0.070), yc_top - 0.016, zwt + 0.030), (sx * xc_top, yc_top - 0.016, zwt - 0.048),
             (sx * xc_top, yc_top + 0.026, zwt - 0.048), (sx * (xc_top - 0.070), yc_top + 0.026, zwt + 0.030)],
        ]), "paint", tint=1)
    b.add(box(xc_top * 1.96, 0.044, 0.068), "paint", M(0, yc_top + 0.010, zwt), tint=1, flat=True)

    if lay["is_open_top"]:
        for sx in (1, -1):
            hx = sx * lay["sx_d"]
            hz = lay["seat_z"] - 0.28
            hy = lay["y_belt"] + 0.03
            b.add(sweep([(hx - sx * 0.10, hy, hz), (hx - sx * 0.08, hy + 0.23, hz), (hx + sx * 0.08, hy + 0.23, hz), (hx + sx * 0.10, hy, hz)], 0.018, 6), "alu")
    else:
        if lay["has_rear_doors"]:
            zb = (lay["z_df0"] + lay["z_dr1"]) * 0.5
            xb_b = _side_section_x(lay, zb)[3] - 0.016
            xb_t = _roof_x_at(lay, zb)
            yb_b = _belt_y_at(lay, zb)
            yb_t = _roof_y_at(lay, zb)
            bp_mat = "canvas" if (lay["is_jeep_open"] and st.get("canvas_top")) else "plastic_black"
            for sx in (1, -1):
                b.add(loft([
                    [(sx * (xb_b - 0.046), y_door0, zb + 0.048), (sx * xb_b, y_door0, zb + 0.048),
                     (sx * xb_b, y_door0, zb - 0.048), (sx * (xb_b - 0.046), y_door0, zb - 0.048)],
                    [(sx * (xb_b - 0.046), yb_b, zb + 0.046), (sx * xb_b, yb_b, zb + 0.046),
                     (sx * xb_b, yb_b, zb - 0.046), (sx * (xb_b - 0.046), yb_b, zb - 0.046)],
                    [(sx * (xb_t - 0.042), yb_t, zb + 0.044), (sx * xb_t, yb_t, zb + 0.044),
                     (sx * xb_t, yb_t, zb - 0.044), (sx * (xb_t - 0.042), yb_t, zb - 0.044)],
                ]), bp_mat, flat=True)

        # Cantrails & Crowned Roof
        roof_mat = "canvas" if st.get("canvas_top") else (
            "#1c2026" if (st.get("roof_two_tone") or st.get("two_tone_upper")) else "paint"
        )
        roof_tint = 1 if roof_mat == "paint" else 0
        z_rf_pts = [zwt - k * (zwt - zrr) / 4.0 for k in range(5)]
        for sx in (1, -1):
            c_pts = [(sx * (_roof_x_at(lay, zz) - 0.016), _roof_y_at(lay, zz) + 0.005, zz) for zz in z_rf_pts]
            b.add(sweep(c_pts, 0.036, 6), roof_mat, tint=roof_tint)

        r_grid = []
        for zz in z_rf_pts:
            rx = _roof_x_at(lay, zz) - 0.006
            ry = _roof_y_at(lay, zz)
            r_grid.append([
                (-rx, ry, zz),
                (-rx * 0.52, ry + 0.028, zz),
                (0.0, ry + 0.036, zz),
                (rx * 0.52, ry + 0.028, zz),
                (rx, ry, zz),
            ])
        b.add(solid_loft(r_grid, thick=0.034), roof_mat, tint=roof_tint)

        if rb > 0.0:
            # High-roof van painted metal roof band (0.22 m) above side windows
            for sx in (1, -1):
                rb_grid_side = [
                    [(sx * (_roof_x_at(lay, zz) - 0.012), _roof_y_at(lay, zz) - rb, zz) for zz in z_rf_pts],
                    [(sx * (_roof_x_at(lay, zz) - 0.016), _roof_y_at(lay, zz) + 0.010, zz) for zz in z_rf_pts],
                ]
                b.add(solid_loft(rb_grid_side, thick=0.042), "paint", tint=1)

        if st.get("roof_rails"):
            for sx in (1, -1):
                rr_pts = [(sx * (_roof_x_at(lay, zz) - 0.075), _roof_y_at(lay, zz) + 0.044, zz) for zz in z_rf_pts[1:]]
                b.add(sweep(rr_pts, 0.016, 6), "alu")
        if not lay["is_jeep_open"] and body != "cabover_truck":
            b.add(hs_bevel(loft([
                rsec(0.022, _roof_y_at(lay, zrr + 0.08) + 0.02, _roof_y_at(lay, zrr + 0.08) + 0.075, zrr + 0.08, 0.005),
                rsec(0.014, _roof_y_at(lay, zrr + 0.18) + 0.02, _roof_y_at(lay, zrr + 0.18) + 0.048, zrr + 0.18, 0.004),
            ]), 0.002, 2), roof_mat, tint=roof_tint)

        # Wide Sculpted Rear Sail Pillars (C/D-pillars) & Fixed Rear Glass / Jeep Canvas Walls
        z_q_front = lay["z_door_end"] - gap
        if body in ("pickup", "cabover_truck"):
            z_cb = lay["z_cab_back"]
            x_cb = _side_section_x(lay, z_cb)[3] - 0.016
            x_cb_t = _roof_x_at(lay, zrr) - 0.010
            y_cb_b = _belt_y_at(lay, z_cb)
            y_cb_t = _roof_y_at(lay, zrr)
            b.add(box(x_cb * 1.92, y_cb_b - lay["floor_y"], 0.06), "paint", M(0, (lay["floor_y"] + y_cb_b) * 0.5, z_cb), tint=1, flat=True)
            for sx in (1, -1):
                b.add(loft([
                    [(sx * (x_cb - 0.115), y_cb_b - 0.01, z_cb + 0.045), (sx * x_cb, y_cb_b - 0.01, z_cb + 0.045),
                     (sx * x_cb, y_cb_b - 0.01, z_cb - 0.045), (sx * (x_cb - 0.115), y_cb_b - 0.01, z_cb - 0.045)],
                    [(sx * (x_cb_t - 0.105), y_cb_t, z_cb + 0.045), (sx * x_cb_t, y_cb_t, z_cb + 0.045),
                     (sx * x_cb_t, y_cb_t, z_cb - 0.045), (sx * (x_cb_t - 0.105), y_cb_t, z_cb - 0.045)],
                ]), "paint", tint=1)
            g.add(box((x_cb_t - 0.115) * 1.9, max(0.16, y_cb_t - y_cb_b - 0.06), 0.010), "glass", M(0, (y_cb_b + y_cb_t) * 0.5, z_cb), flat=True)
        else:
            yc_q = _belt_y_at(lay, z_q_front)
            xc_q = _side_section_x(lay, z_q_front)[3] - 0.016
            yr_r = _roof_y_at(lay, zrr)
            xr_r = _roof_x_at(lay, zrr)

            if lay["trunk"] == "decklid":
                # Sedan / coupe: wide sculpted painted C-pillar sail panels (+35% width)
                z_deck = lay["z_cab_back"]
                xd_q = _side_section_x(lay, z_deck)[3] - 0.016
                yd_q = _belt_y_at(lay, z_deck)
                sail_z1 = z_q_front - 0.01
                sail_top1 = min(zrr + 0.30, sail_z1 - 0.02)
                yt1 = _roof_y_at(lay, sail_top1)
                xt1 = _roof_x_at(lay, sail_top1)
                for sx in (1, -1):
                    b.add(loft([
                        [(sx * (xd_q - 0.115), yd_q - 0.010, sail_z1), (sx * xc_q, yc_q - 0.010, sail_z1),
                         (sx * xd_q, yd_q - 0.010, z_deck), (sx * (xd_q - 0.115), yd_q - 0.010, z_deck)],
                        [(sx * (xt1 - 0.102), yt1 - 0.002, sail_top1), (sx * xt1, yt1 - 0.002, sail_top1),
                         (sx * xr_r, yr_r - 0.002, zrr - 0.02), (sx * (xr_r - 0.102), yr_r - 0.002, zrr - 0.02)],
                    ]), "paint", tint=1)
                # Fixed sloped rear windshield nested cleanly between C-pillars
                rw_grid = [
                    [(-xd_q + 0.10, yd_q + 0.008, z_deck + 0.01), (0.0, yd_q + 0.024, z_deck - 0.01), (xd_q - 0.10, yd_q + 0.008, z_deck + 0.01)],
                    [(-xr_r + 0.09, yr_r - 0.005, zrr), (0.0, yr_r + 0.014, zrr - 0.015), (xr_r - 0.09, yr_r - 0.005, zrr)],
                ]
                g.add(solid_loft(rw_grid, thick=0.008), "glass")
            elif lay["is_jeep_open"] and st.get("canvas_top"):
                # Canvas-top jeep (La Dalat / UAZ Hunter / BJ212): enclosed canvas walls with rectangular inset windows
                z_dp = max(z_rear + 0.05, zrr - 0.04)
                xd_q = _side_section_x(lay, z_dp)[3] - 0.016
                yd_q = _belt_y_at(lay, z_dp)
                for sx in (1, -1):
                    # Side canvas enclosure wall (z_q_front .. z_dp)
                    z_w1 = z_q_front - 0.12
                    z_w0 = z_dp + 0.14
                    if z_w1 - z_w0 > 0.14:
                        yb_lo = _lerp(yc_q, yd_q, 0.5)
                        yr_hi = _lerp(_roof_y_at(lay, z_q_front), yr_r, 0.5)
                        y_w0 = yb_lo + (yr_hi - yb_lo) * 0.24
                        y_w1 = yr_hi - (yr_hi - yb_lo) * 0.24
                        x_w0 = _lerp(_side_section_x(lay, z_w1)[3] - 0.016, _roof_x_at(lay, z_w1) - 0.012, 0.25)
                        x_w1 = _lerp(_side_section_x(lay, z_w1)[3] - 0.016, _roof_x_at(lay, z_w1) - 0.012, 0.75)
                        # Lower & upper horizontal canvas aprons + front & rear canvas posts
                        b.add(solid_loft([
                            [(sx * (xc_q - 0.012), yc_q - 0.008, z_q_front), (sx * (xd_q - 0.012), yd_q - 0.008, z_dp - 0.02)],
                            [(sx * x_w0, y_w0, z_q_front), (sx * x_w0, y_w0, z_dp - 0.02)],
                        ], thick=0.018), "canvas")
                        b.add(solid_loft([
                            [(sx * x_w1, y_w1, z_q_front), (sx * x_w1, y_w1, z_dp - 0.02)],
                            [(sx * (_roof_x_at(lay, z_q_front) - 0.012), _roof_y_at(lay, z_q_front) + 0.004, z_q_front),
                             (sx * (xr_r - 0.012), yr_r + 0.004, z_dp - 0.02)],
                        ], thick=0.018), "canvas")
                        b.add(solid_loft([
                            [(sx * x_w0, y_w0, z_q_front), (sx * x_w0, y_w0, z_w1)],
                            [(sx * x_w1, y_w1, z_q_front), (sx * x_w1, y_w1, z_w1)],
                        ], thick=0.018), "canvas")
                        b.add(solid_loft([
                            [(sx * x_w0, y_w0, z_w0), (sx * x_w0, y_w0, z_dp - 0.02)],
                            [(sx * x_w1, y_w1, z_w0), (sx * x_w1, y_w1, z_dp - 0.02)],
                        ], thick=0.018), "canvas")
                        g.add(solid_loft([
                            [(sx * x_w0, y_w0, z_w1), (sx * x_w0, y_w0, z_w0)],
                            [(sx * x_w1, y_w1, z_w1), (sx * x_w1, y_w1, z_w0)],
                        ], thick=0.008), "glass")
                    else:
                        b.add(solid_loft([
                            [(sx * (xc_q - 0.012), yc_q - 0.008, z_q_front), (sx * (xd_q - 0.012), yd_q - 0.008, z_dp - 0.02)],
                            [(sx * (_roof_x_at(lay, z_q_front) - 0.012), _roof_y_at(lay, z_q_front) + 0.004, z_q_front),
                             (sx * (xr_r - 0.012), yr_r + 0.004, z_dp - 0.02)],
                        ], thick=0.020), "canvas")
                # Rear canvas curtain above tailgate with centered rectangular window
                y_r_lo = max(lay["y_bed_top"], yd_q)
                y_r_hi = yr_r
                y_rw0 = _lerp(y_r_lo, y_r_hi, 0.24)
                y_rw1 = _lerp(y_r_lo, y_r_hi, 0.74)
                x_rw = xr_r * 0.44
                b.add(box(xd_q * 1.92, max(0.08, y_rw0 - y_r_lo + 0.02), 0.024), "canvas", M(0, 0.5 * (y_r_lo + y_rw0), z_dp), flat=True)
                b.add(box(xr_r * 1.92, max(0.08, y_r_hi - y_rw1 + 0.02), 0.024), "canvas", M(0, 0.5 * (y_rw1 + y_r_hi), z_dp), flat=True)
                for sx in (1, -1):
                    side_w = max(0.10, xr_r - x_rw)
                    b.add(box(side_w, y_rw1 - y_rw0 + 0.02, 0.024), "canvas", M(sx * (x_rw + side_w * 0.5), 0.5 * (y_rw0 + y_rw1), z_dp), flat=True)
                g.add(box(x_rw * 2.0, y_rw1 - y_rw0, 0.008), "glass", M(0, 0.5 * (y_rw0 + y_rw1), z_dp), flat=True)
            else:
                # Hatch / SUV / MPV / Van / Mini-SUV: C-pillar + wide sculpted D-pillar sail (+35%) framing quarter glass!
                z_dp = max(z_rear + 0.05, zrr - 0.05)
                xd_q = _side_section_x(lay, z_dp)[3] - 0.016
                yd_q = _belt_y_at(lay, z_dp)
                d_w = 0.30 if body in ("mini_suv", "hatch") else 0.22
                zt1 = zrr + d_w * 0.85
                yt1 = _roof_y_at(lay, zt1)
                xt1 = _roof_x_at(lay, zt1)
                for sx in (1, -1):
                    # Thick sculpted D-pillar sail panel flush with roof cantrail
                    b.add(loft([
                        [(sx * (xd_q - 0.108), yd_q - 0.012, z_dp + d_w), (sx * xd_q, yd_q - 0.012, z_dp - 0.03),
                         (sx * xd_q, yd_q + 0.024, z_dp - 0.03), (sx * (xd_q - 0.108), yd_q + 0.024, z_dp + d_w)],
                        [(sx * (xt1 - 0.095), yt1 - 0.004, zt1), (sx * xr_r, yr_r - 0.004, zrr - 0.03),
                         (sx * xr_r, yr_r + 0.012, zrr - 0.03), (sx * (xt1 - 0.095), yt1 + 0.012, zt1)],
                    ]), "paint", tint=1)
                    # Quarter glass + sculpted C-pillar post between rear door trailing edge and D-pillar sail
                    if z_q_front - (z_dp + d_w) > 0.14:
                        zc_p = z_q_front - 0.075
                        xc_pt = _roof_x_at(lay, zc_p)
                        yc_pt = _roof_y_at(lay, zc_p)
                        b.add(loft([
                            [(sx * (xc_q - 0.045), yc_q - 0.008, z_q_front + 0.005), (sx * xc_q, yc_q - 0.008, zc_p),
                             (sx * xc_q, yc_q + 0.020, zc_p), (sx * (xc_q - 0.045), yc_q + 0.020, z_q_front + 0.005)],
                            [(sx * (xc_pt - 0.042), yc_pt - 0.004, z_q_front + 0.005), (sx * xc_pt, yc_pt - 0.004, zc_p),
                             (sx * xc_pt, yc_pt + 0.012, zc_p), (sx * (xc_pt - 0.042), yc_pt + 0.012, z_q_front + 0.005)],
                        ]), "paint", tint=1)
                        zq1 = zc_p + 0.015
                        zq0 = z_dp + d_w - 0.01
                        if zq1 - zq0 > 0.08:
                            q_grid = [
                                [(sx * (xc_q - 0.012), yc_q + 0.012, zq1), (sx * (xd_q - 0.012), yd_q + 0.012, zq0)],
                                [(sx * (_roof_x_at(lay, zq1) - 0.012), _roof_y_at(lay, zq1) - rb - 0.014, min(zq1 - 0.02, zrr + (zq1 - zq0) * 0.85)),
                                 (sx * (xr_r - 0.012), yr_r - rb - 0.014, zrr + d_w * 0.82)],
                            ]
                            q_mat = "paint" if st.get("panel_van") else "glass"
                            (b if q_mat == "paint" else g).add(solid_loft(q_grid, thick=0.012 if q_mat == "paint" else 0.008), q_mat, tint=1 if q_mat == "paint" else 0)

    # 6. Rear Quarter Panels, Curved Rear Bumper, Hollow Trunk/Bed/Engine Bay & Lights
    z_q_start = lay["z_door_end"] - gap
    if z_q_start - z_rear > 0.08:
        zs_q = _z_samples(z_q_start, z_rear, lay)
        for sx in (1, -1):
            b.add(
                _make_side_panel(
                    lay, sx, zs_q,
                    lambda z: max(h0 + (0.06 if z < zr - ar * 0.85 else 0.0), _arch_y(lay, z)),
                    lambda z: _belt_y_at(lay, z),
                    thick=0.064 if body in ("pickup", "cabover_truck") else 0.055,
                ),
                "paint", tint=1,
            )
            b.add(box(0.030, max(0.16, lay["y_belt"] - lay["y_bed_floor"]), z_q_start - z_rear - 0.08),
                  "plastic_black" if body in ("pickup", "cabover_truck") else "carpet",
                  M(sx * x_trunk_half, (lay["y_bed_floor"] + lay["y_belt"]) * 0.5, (z_q_start + z_rear) * 0.5), flat=True)

        for sx in (1, -1):
            xr_j = _side_section_x(lay, lay["z_door_end"])[3] - 0.038
            b.add(box(0.032, lay["y_belt"] - y_door0, 0.036), "plastic_black", M(sx * xr_j, (y_door0 + lay["y_belt"]) * 0.5, lay["z_door_end"] - 0.008), flat=True)

    # Hollow trunk floor / corrugated pickup bed / mid-engine V8/V10 supercar engine bay
    z_cargo_front = lay["z_cab_back"] if body in ("pickup", "cabover_truck") else (
        lay["z_trunk_hinge"] if lay["is_open_top"] else (lay["rear_z"] - 0.16 if lay["rear_z"] is not None else lay["seat_z"] - 0.28)
    )
    cargo_len = max(0.24, z_cargo_front - (z_rear + 0.04))
    z_cargo_ctr = (z_cargo_front + z_rear + 0.04) * 0.5
    if body in ("pickup", "cabover_truck"):
        it.add(box(x_trunk_half * 2.02, 0.040, cargo_len), "plastic_black", M(0, lay["y_bed_floor"] - 0.020, z_cargo_ctr), flat=True)
        for rx in (-0.36, -0.18, 0.0, 0.18, 0.36):
            it.add(box(0.026, 0.014, cargo_len * 0.92), "steel_dark", M(rx * x_trunk_half * 1.7, lay["y_bed_floor"] + 0.006, z_cargo_ctr), flat=True)
        if body == "pickup" and not st.get("cabover_mini"):
            zb_bar = z_cargo_front - 0.05
            bx_wall = _side_section_x(lay, zb_bar)[3] - 0.045
            for sx in (1, -1):
                b.add(sweep([
                    (sx * bx_wall, lay["y_bed_top"], zb_bar),
                    (sx * (bx_wall - 0.06), lay["y_roof"] - 0.04, zb_bar - 0.04),
                    (sx * bx_wall, lay["y_bed_top"], zb_bar - 0.36),
                ], 0.024, 6), "steel_dark")
            b.add(box((bx_wall - 0.06) * 2.0, 0.032, 0.042), "steel_dark", M(0, lay["y_roof"] - 0.04, zb_bar - 0.04), flat=True)
    elif st.get("mid_engine") or body == "supercar":
        # Mid-engine supercar engine bay (V10/V8 intake plenum, red valve covers, alloy cross-brace!)
        ey = lay["y_bed_floor"] + 0.05
        it.add(box(x_trunk_half * 1.98, 0.040, cargo_len), "steel_dark", M(0, ey - 0.03, z_cargo_ctr), flat=True)
        it.add(hs_bevel(box(0.36, 0.14, cargo_len * 0.62), 0.012, 2), "alu", M(0, ey + 0.06, z_cargo_ctr + 0.06))
        for sx in (1, -1):
            it.add(box(0.11, 0.09, cargo_len * 0.56), "plastic_red", M(sx * 0.22, ey + 0.04, z_cargo_ctr + 0.06), flat=True)
            it.add(sweep([(sx * 0.32, ey + 0.12, z_cargo_front - 0.05), (-sx * 0.32, ey + 0.12, z_rear + 0.15)], 0.012, 6), "steel_dark")
    else:
        it.add(box(x_trunk_half * 2.02, 0.036, cargo_len), "carpet", M(0, lay["y_bed_floor"] - 0.018, z_cargo_ctr), flat=True)

    if lay["is_open_top"] and lay["z_cab_back"] > lay["z_trunk_hinge"] + 0.05:
        # Roadster fixed painted rear tonneau deck between seats/rollbars and compact trunk hinge
        z_t1 = lay["z_cab_back"] + 0.02
        z_t0 = lay["z_trunk_hinge"] + 0.012
        zt_pts = [z_t1 - k * (z_t1 - z_t0) / 3.0 for k in range(4)]
        ton_grid = []
        for zz in zt_pts:
            xt = _side_section_x(lay, zz)[3] - 0.018
            yt = _belt_y_at(lay, zz)
            ton_grid.append([(-xt, yt, zz), (0.0, yt + 0.014, zz), (xt, yt, zz)])
        b.add(solid_loft(ton_grid, thick=0.030), "paint", tint=1)
        b.add(box(_side_section_x(lay, z_t1)[3] * 1.92, max(0.10, _belt_y_at(lay, z_t1) - lay["y_bed_floor"]), 0.036),
              "leather_black", M(0, (lay["y_bed_floor"] + _belt_y_at(lay, z_t1)) * 0.5, z_t1), flat=True)

    # Curved wrap-around Rear Bumper & Lower Sill matching rear fender x0..x3 (ZERO ear wings!)
    nx_pts = [-1.0, -0.72, -0.38, 0.0, 0.38, 0.72, 1.0]
    xr0, xr1, xr2, xr3 = _side_section_x(lay, z_rear)
    y_sill_rear = min(lay["y_bed_floor"] + 0.06, lay["y_belt"] - 0.10)
    rb_grid = []
    for lvl_t, x_lvl, y_off, z_off in (
        (1.0, xr3 - 0.018, 0.0, 0.022),
        (0.45, xr2 - 0.018, 0.0, 0.016),
        (0.0, xr0 - 0.026, 0.060, 0.042),
    ):
        row = []
        for fx in nx_pts:
            px = x_lvl * fx
            pz = _tail_z_at_x(lay, px) + z_off
            py = _lerp(h0 + y_off, y_sill_rear, lvl_t)
            row.append((px, py, pz))
        rb_grid.append(row)
    b.add(solid_loft(rb_grid, thick=0.030), "paint", tint=1)

    if lay["trunk"] == "decklid":
        # Fixed painted rear fascia panel below trunk lip (keeps taillights & lower valence attached to body)
        y_lip_bot = _belt_y_at(lay, z_rear) - 0.10
        if y_lip_bot > y_sill_rear + 0.02:
            val_grid = [
                [((xr3 - 0.018) * fx, y_sill_rear - 0.01, _tail_z_at_x(lay, (xr3 - 0.018) * fx) + 0.020) for fx in nx_pts],
                [((xr3 - 0.018) * fx, y_lip_bot, _tail_z_at_x(lay, (xr3 - 0.018) * fx) + 0.018) for fx in nx_pts],
            ]
            b.add(solid_loft(val_grid, thick=0.028), "paint", tint=1)

    rbump_grid = [
        [((xr0 - 0.024) * fx, h0 + 0.045, _tail_z_at_x(lay, (xr0 - 0.024) * fx) - 0.002) for fx in nx_pts],
        [((xr1 - 0.024) * fx, h0 + 0.125, _tail_z_at_x(lay, (xr1 - 0.024) * fx) - 0.006) for fx in nx_pts],
    ]
    b.add(solid_loft(rbump_grid, thick=0.026), "chrome" if st.get("chrome_bumper") else "plastic_black")

    _build_taillights(b, lay, _belt_y_at(lay, z_rear) - 0.065)

    pr_y, pr_z = h0 + 0.21, _tail_z_at_x(lay, 0.0) - 0.024
    b.add(box(0.345, 0.175, 0.016), "plastic_black", M(0, pr_y, pr_z + 0.008), flat=True)
    B.plate("R", (0.0, pr_y, pr_z - 0.004), rot=(0.0, pi, 0.0), size=(0.33, 0.165))

    return b, g, it


# ---------------------------------------------------------------------------
# Articulated Doors (hinged / coach / slide / scissor) & Trunks
# ---------------------------------------------------------------------------

def _build_doors(B, lay):
    """Build articulated door pivots (`door_fl`, `door_fr`, `door_rl`, `door_rr`) with outer skin,
    window frame, translucent glass, recessed interior door card + armrest, handles, and side mirrors."""
    st = lay["st"]
    body = lay["body"]
    gap = lay["gap"]
    y_door0 = lay["y_door0"]

    for d_spec in lay["doors"]:
        dname = d_spec if d_spec.startswith("door_") else f"door_{d_spec.split('_')[0]}"
        is_left = "l" in d_spec.split("_")[0]
        is_front = d_spec.split("_")[0].startswith("f")
        sx = 1 if is_left else -1

        kind = "slide" if "_slide" in d_spec else "coach" if "_coach" in d_spec else "scissor" if "_scissor" in d_spec else "hinged"

        if is_front:
            z1 = lay["z_df1"] - gap
            z0 = lay["z_df0"] + gap
        else:
            z1 = lay["z_dr1"] - gap
            z0 = lay["z_dr0"] + gap

        if z1 - z0 < 0.20:
            continue

        _, _, x2_f, x3_f = _side_section_x(lay, z1)
        _, _, x2_r, x3_r = _side_section_x(lay, z0)
        x_hinge = max(x2_f, x3_f) - 0.015 if kind != "coach" else max(x2_r, x3_r) - 0.015

        if kind == "slide":
            slide_z = -_clamp((z1 - z0) * 0.92, 0.64, 0.88)
            dh = B.add_hinged_door(
                dname,
                hinge_pos=(sx * x_hinge, (y_door0 + _belt_y_at(lay, z1)) * 0.5, z1 - 0.015),
                open_axis="y",
                open_angle=0.0,
                kind="slide",
                slide_dir=(sx * 0.09, 0.0, slide_z),
            )
        elif kind == "coach":
            dh = B.add_hinged_door(
                dname,
                hinge_pos=(sx * x_hinge, (y_door0 + _belt_y_at(lay, z0)) * 0.5, z0 + 0.015),
                open_axis="y",
                open_angle=(1.05 if sx > 0 else -1.05),
                kind="coach",
            )
        elif kind == "scissor":
            dh = B.add_hinged_door(
                dname,
                hinge_pos=(sx * x_hinge, _belt_y_at(lay, z1) - 0.04, z1 - 0.02),
                open_axis="x",
                open_angle=0.92,
                kind="scissor",
            )
        else:
            dh = B.add_hinged_door(
                dname,
                hinge_pos=(sx * x_hinge, (y_door0 + _belt_y_at(lay, z1)) * 0.5, z1 - 0.015),
                open_axis="y",
                open_angle=(-0.92 if sx > 0 else 0.92),
                kind="hinged",
            )

        dp = dh.part()
        dg = dh.glass()

        # 1. Outer painted door skin matching body cross-section (clipped cleanly above wheel arches)
        zs_d = _z_samples(z1, z0, lay)
        dp.add(
            _make_side_panel(lay, sx, zs_d, lambda z: _arch_y(lay, z), lambda z: _belt_y_at(lay, z), thick=0.036),
            "paint", tint=1,
        )
        if body in ("suv", "mini_suv", "pickup", "crossover"):
            dp.add(
                _make_side_panel(
                    lay, sx, zs_d,
                    lambda z: _arch_y(lay, z),
                    lambda z: min(_belt_y_at(lay, z) - 0.08, _arch_y(lay, z) + 0.090),
                    thick=0.012,
                ),
                "plastic_black",
            )

        # 2. Recessed interior door card + armrest pad (strictly INSIDE narrowest outer skin `x3 - 0.044`!)
        z_mid = (z1 + z0) * 0.5
        yb_min = min(_belt_y_at(lay, z1), _belt_y_at(lay, z_mid), _belt_y_at(lay, z0))
        y_lo_max = max(_arch_y(lay, z1), _arch_y(lay, z0))
        x_skin_min = min(
            _side_section_x(lay, z1)[0], _side_section_x(lay, z1)[3],
            _side_section_x(lay, z_mid)[0], _side_section_x(lay, z_mid)[3],
            _side_section_x(lay, z0)[0], _side_section_x(lay, z0)[3],
        )
        x_card_outer = x_skin_min - 0.042
        card_mat = "leather_tan" if st.get("two_tone_upper") or st.get("grille") in ("rr_pantheon", "bentley_mesh", "maserati_trident") else "leather_black"
        card_h = max(0.14, yb_min - y_lo_max - 0.08)
        card_y = y_lo_max + 0.035 + card_h * 0.5
        card_len = max(0.18, (z1 - z0) * 0.76)
        dp.add(box(0.020, card_h, card_len), card_mat, M(sx * (x_card_outer - 0.012), card_y, z_mid), flat=True)
        # Armrest protrudes INWARD toward cabin (x_card_outer - 0.040), never outside!
        dp.add(hs_bevel(box(0.046, 0.040, card_len * 0.60), 0.008, 2), card_mat, M(sx * (x_card_outer - 0.040), yb_min - 0.14, z_mid - 0.02))

        # 3. Exterior pull handle
        zh = z0 + 0.14 if kind != "coach" else z1 - 0.14
        xh = _side_section_x(lay, zh)[3] + 0.014
        h_mat = "chrome" if st.get("chrome_bumper") or st.get("grille") in ("rr_pantheon", "vintage_chrome", "merc_classic") else "paint"
        dp.add(hs_bevel(box(0.024, 0.022, 0.120), 0.005, 2), h_mat, M(sx * xh, _belt_y_at(lay, zh) - 0.070, zh), tint=1 if h_mat == "paint" else 0)

        # 4. Window sash frame + translucent side window glass (or canvas door top on canvas jeeps)
        if not lay["is_open_top"] and not (lay["is_jeep_open"] and not st.get("canvas_top")):
            rb = lay["roof_band"]
            zr_top = z0 + 0.02
            if is_front:
                zf_top = min(z1 - 0.14, max(zr_top + 0.32, min(lay["z_ws_top"] - 0.01, z1 - 0.18)))
                z_win_f = min(zf_top + 0.02, z1 - 0.16) if not (lay["is_jeep_open"] and st.get("canvas_top")) else (z1 - 0.025)
            else:
                zf_top = z1 - 0.02
                z_win_f = z1 - 0.025
            if zf_top - zr_top < 0.14:
                zf_top = z1 - 0.02
                zr_top = z0 + 0.02
            yb_f = _belt_y_at(lay, z_win_f)
            yb_r = _belt_y_at(lay, z0 + 0.025)
            xb_f = _side_section_x(lay, z_win_f)[3] - 0.018
            xb_r = _side_section_x(lay, z0 + 0.025)[3] - 0.018
            xt_f = _roof_x_at(lay, zf_top) - 0.016
            xt_r = _roof_x_at(lay, zr_top) - 0.016
            yt_f = _roof_y_at(lay, zf_top) - rb - 0.016
            yt_r = _roof_y_at(lay, zr_top) - rb - 0.016

            if lay["is_jeep_open"] and st.get("canvas_top"):
                # Canvas upper door enclosure with smaller rectangular window inset
                b_f = _lerp(z_win_f, z0 + 0.025, 0.16)
                b_r = _lerp(z_win_f, z0 + 0.025, 0.84)
                t_f = _lerp(zf_top, zr_top, 0.16)
                t_r = _lerp(zf_top, zr_top, 0.84)
                xw_bf = _lerp(xb_f, xb_r, 0.16)
                xw_br = _lerp(xb_f, xb_r, 0.84)
                xw_tf = _lerp(xt_f, xt_r, 0.16)
                xw_tr = _lerp(xt_f, xt_r, 0.84)
                yw_bf = _lerp(yb_f, yt_f, 0.22)
                yw_br = _lerp(yb_r, yt_r, 0.22)
                yw_tf = _lerp(yb_f, yt_f, 0.78)
                yw_tr = _lerp(yb_r, yt_r, 0.78)
                xw_lo_f = _lerp(xw_bf, xw_tf, 0.22)
                xw_lo_r = _lerp(xw_br, xw_tr, 0.22)
                xw_hi_f = _lerp(xw_bf, xw_tf, 0.78)
                xw_hi_r = _lerp(xw_br, xw_tr, 0.78)
                dp.add(solid_loft([
                    [(sx * xb_f, yb_f - 0.005, z_win_f), (sx * xb_r, yb_r - 0.005, z0 + 0.025)],
                    [(sx * xw_lo_f, yw_bf, z_win_f), (sx * xw_lo_r, yw_br, z0 + 0.025)],
                ], thick=0.016), "canvas")
                dp.add(solid_loft([
                    [(sx * xw_hi_f, yw_tf, zf_top), (sx * xw_hi_r, yw_tr, zr_top)],
                    [(sx * xt_f, yt_f, zf_top), (sx * xt_r, yt_r, zr_top)],
                ], thick=0.016), "canvas")
                dp.add(solid_loft([
                    [(sx * xw_lo_f, yw_bf, z_win_f), (sx * xw_lo_f, yw_bf, b_f)],
                    [(sx * xw_hi_f, yw_tf, zf_top), (sx * xw_hi_f, yw_tf, t_f)],
                ], thick=0.016), "canvas")
                dp.add(solid_loft([
                    [(sx * xw_lo_r, yw_br, b_r), (sx * xw_lo_r, yw_br, z0 + 0.025)],
                    [(sx * xw_hi_r, yw_tr, t_r), (sx * xw_hi_r, yw_tr, zr_top)],
                ], thick=0.016), "canvas")
                dg.add(solid_loft([
                    [(sx * xw_lo_f, yw_bf, b_f), (sx * xw_lo_r, yw_br, b_r)],
                    [(sx * xw_hi_f, yw_tf, t_f), (sx * xw_hi_r, yw_tr, t_r)],
                ], thick=0.008), "glass")
            else:
                if is_front:
                    # Black plastic mirror sail gusset triangle cleanly along A-pillar diagonal + 3-row glass loft
                    z_tri_f = z1 - 0.018
                    yb_tf = _belt_y_at(lay, z_tri_f)
                    xb_tf = _side_section_x(lay, z_tri_f)[3] - 0.018
                    t_tri = 0.26
                    z_apex = _lerp(z_tri_f, zf_top, t_tri)
                    y_apex = _lerp(yb_tf, yt_f, t_tri)
                    x_apex = _lerp(xb_tf, xt_f, t_tri)
                    z_sail = z_apex
                    yb_sail = _belt_y_at(lay, z_sail)
                    xb_sail = _side_section_x(lay, z_sail)[3] - 0.018
                    dp.add(solid_loft([
                        [(sx * xb_tf, yb_tf - 0.004, z_tri_f), (sx * xb_sail, yb_sail - 0.004, z_sail)],
                        [(sx * x_apex, y_apex, z_apex + 0.004), (sx * x_apex, y_apex, z_apex - 0.004)],
                    ], thick=0.016), "plastic_black")

                    win_grid = [
                        [(sx * xb_sail, yb_sail - 0.005, z_sail), (sx * xb_r, yb_r - 0.005, z0 + 0.025)],
                        [(sx * x_apex, y_apex, z_apex), (sx * _lerp(xb_r, xt_r, t_tri), _lerp(yb_r, yt_r, t_tri), _lerp(z0 + 0.025, zr_top, t_tri))],
                        [(sx * xt_f, yt_f, zf_top), (sx * xt_r, yt_r, zr_top)],
                    ]
                    dg.add(solid_loft(win_grid, thick=0.008), "glass")

                    if body not in ("coupe", "supercar"):
                        sash_mat = "chrome" if st.get("two_tone_upper") or st.get("grille") in ("merc_classic", "audi_single", "rr_pantheon", "kodo") else "plastic_black"
                        dp.add(sweep([
                            (sx * xb_tf, yb_tf, z_tri_f),
                            (sx * x_apex, y_apex, z_apex),
                            (sx * xt_f, yt_f + 0.004, zf_top),
                            (sx * xt_r, yt_r + 0.004, zr_top),
                            (sx * xb_r, yb_r, z0 + 0.020),
                        ], 0.018, 6), sash_mat)
                        dp.add(sweep([(sx * xb_sail, yb_sail, z_sail), (sx * x_apex, y_apex, z_apex)], 0.011, 6), "plastic_black")
                else:
                    win_grid = [
                        [(sx * xb_f, yb_f - 0.005, z_win_f), (sx * xb_r, yb_r - 0.005, z0 + 0.025)],
                        [(sx * xt_f, yt_f, zf_top), (sx * xt_r, yt_r, zr_top)],
                    ]
                    dg.add(solid_loft(win_grid, thick=0.008), "glass")

                    if body not in ("coupe", "supercar"):
                        sash_mat = "chrome" if st.get("two_tone_upper") or st.get("grille") in ("merc_classic", "audi_single", "rr_pantheon", "kodo") else "plastic_black"
                        dp.add(sweep([(sx * xb_f, yb_f, z_win_f), (sx * xt_f, yt_f + 0.004, zf_top), (sx * xt_r, yt_r + 0.004, zr_top), (sx * xb_r, yb_r, z0 + 0.020)], 0.018, 6), sash_mat)

        # 5. Front doors carry sculpted side-view mirrors
        if is_front:
            zm = z1 - 0.13
            ym = _belt_y_at(lay, zm) + 0.032
            xm = _side_section_x(lay, zm)[3]
            dp.add(box(0.060, 0.026, 0.042), "plastic_black", M(sx * (xm + 0.016), ym - 0.01, zm), flat=True)
            cap_mat = "plastic_black" if st.get("grille") == "vf3_block" or body == "mini_suv" else "paint"
            dp.add(hs_bevel(box(0.134, 0.076, 0.090), 0.015, 2), cap_mat, M(sx * (xm + 0.084), ym + 0.022, zm - 0.01), tint=1 if cap_mat == "paint" else 0)
            dp.add(box(0.092, 0.013, 0.014), "lens_amber", M(sx * (xm + 0.088), ym + 0.022, zm + 0.034), flat=True)
            dp.add(box(0.094, 0.050, 0.010), "chrome", M(sx * (xm + 0.084), ym + 0.022, zm - 0.054), flat=True)


def _build_trunk(B, lay):
    """Build articulated rear trunk / hatch / tailgate / side-swing / barn doors over hollow cargo bay."""
    L, W = lay["L"], lay["W"]
    st = lay["st"]
    body = lay["body"]
    tk = lay["trunk"]
    z_rear = -L * 0.50 + lay["tail_sweep"]
    x_hw = _clamp(W * 0.34, 0.46, 0.64) - 0.008

    if tk == "decklid":
        z_hinge = lay["z_trunk_hinge"]
        y_hinge = _belt_y_at(lay, z_hinge)
        z_lip = _tail_z_at_x(lay, 0.0) + 0.012
        y_lip = _belt_y_at(lay, z_rear)
        is_super = (body == "supercar" or st.get("mid_engine"))
        ang_deck = 0.72 if lay["is_open_top"] else (0.66 if is_super else 0.74)
        th = B.add_trunk("trunk", hinge_pos=(0.0, y_hinge, z_hinge), open_axis="x", open_angle=ang_deck, kind="decklid")
        tp = th.part()
        d_grid = [
            [(-x_hw, y_hinge - 0.004, z_hinge), (0.0, y_hinge + 0.012, z_hinge), (x_hw, y_hinge - 0.004, z_hinge)],
            [(-x_hw, y_lip, _tail_z_at_x(lay, x_hw) + 0.012), (0.0, y_lip + 0.012, z_lip), (x_hw, y_lip, _tail_z_at_x(lay, x_hw) + 0.012)],
            [(-x_hw * 0.96, y_lip - 0.10, _tail_z_at_x(lay, x_hw) + 0.006), (0.0, y_lip - 0.10, z_lip - 0.004), (x_hw * 0.96, y_lip - 0.10, _tail_z_at_x(lay, x_hw) + 0.006)],
        ]
        tp.add(solid_loft(d_grid, thick=0.026), "paint", tint=1)
        if is_super:
            for k in range(5):
                zz_l = _lerp(z_hinge - 0.12, z_lip + 0.16, k / 4.0)
                yy_l = _lerp(y_hinge, y_lip, _clamp((z_hinge - zz_l) / max(0.2, z_hinge - z_lip), 0.0, 1.0)) + 0.014
                tp.add(box(x_hw * 1.15, 0.014, 0.042), "plastic_black", M(0, yy_l, zz_l, -0.10), flat=True)
        tp.add(box(x_hw * 1.4, 0.018, 0.018), "chrome", M(0, y_lip - 0.02, z_lip - 0.016), flat=True)
        if st.get("spoiler"):
            tp.add(hs_bevel(box(x_hw * 1.84, 0.024, 0.14), 0.006, 2), "paint", M(0, y_lip + 0.095 if body in ("supercar", "coupe", "sedan") else y_lip + 0.03, z_lip + 0.05), tint=1)
            for sx in (1, -1):
                tp.add(box(0.024, 0.085, 0.06), "plastic_black", M(sx * x_hw * 0.55, y_lip + 0.05, z_lip + 0.05), flat=True)

    elif tk == "hatch":
        z_hinge = lay["z_roof_rear"]
        y_hinge = _roof_y_at(lay, z_hinge)
        z_bot = _tail_z_at_x(lay, 0.0) + 0.012
        y_belt_r = _belt_y_at(lay, z_rear)
        y_bot = min(lay["y_bed_floor"] + 0.07, y_belt_r - 0.12)
        z_mid = _lerp(z_hinge, z_bot, 0.54)
        xr = _roof_x_at(lay, z_hinge) - 0.04

        th = B.add_trunk("trunk", hinge_pos=(0.0, y_hinge, z_hinge), open_axis="x", open_angle=0.96, kind="hatch")
        tp = th.part()
        tg = th.glass()

        h_grid = [
            [(-x_hw, y_belt_r, _lerp(z_hinge, _tail_z_at_x(lay, x_hw), 0.54)), (0.0, y_belt_r + 0.012, z_mid - 0.010), (x_hw, y_belt_r, _lerp(z_hinge, _tail_z_at_x(lay, x_hw), 0.54))],
            [(-x_hw, y_bot, _tail_z_at_x(lay, x_hw) + 0.012), (0.0, y_bot, z_bot - 0.010), (x_hw, y_bot, _tail_z_at_x(lay, x_hw) + 0.012)],
        ]
        tp.add(solid_loft(h_grid, thick=0.032), "paint", tint=1)
        tp.add(box(x_hw * 1.65, max(0.12, y_belt_r - y_bot - 0.05), 0.018), "plastic_black", M(0, (y_belt_r + y_bot) * 0.5, z_bot + 0.024), flat=True)
        tp.add(box(x_hw * 1.25, 0.022, 0.018), "chrome" if not st.get("panel_van") else "plastic_black", M(0, y_belt_r - 0.03, z_mid - 0.022), flat=True)
        tp.add(hs_bevel(box(xr * 1.88, 0.034, 0.13), 0.008, 2), "paint", M(0, y_hinge + 0.015, z_hinge - 0.05), tint=1)

        for sx in (1, -1):
            tp.add(sweep([(sx * (xr - 0.02), y_hinge - 0.01, z_hinge), (sx * (x_hw - 0.02), y_belt_r, z_mid)], 0.026, 6), "paint", tint=1)
        hw_grid = [
            [(-x_hw + 0.05, y_belt_r + 0.005, z_mid), (0.0, y_belt_r + 0.012, z_mid - 0.01), (x_hw - 0.05, y_belt_r + 0.005, z_mid)],
            [(-xr + 0.05, y_hinge - 0.01, z_hinge), (0.0, y_hinge + 0.004, z_hinge - 0.01), (xr - 0.05, y_hinge - 0.01, z_hinge)],
        ]
        tg.add(solid_loft(hw_grid, thick=0.008), "glass")
        tp.add(box(0.30, 0.014, 0.014), "rubber", M(0.08, y_belt_r + 0.035, z_mid - 0.018, 0, 0, 0.14), flat=True)

    elif tk == "tailgate":
        y_floor = lay["y_bed_floor"]
        y_top = lay["y_bed_top"]
        z_hinge = _tail_z_at_x(lay, 0.0) + 0.012
        gate_h = max(0.28, y_top - y_floor)
        th = B.add_trunk("trunk", hinge_pos=(0.0, y_floor, z_hinge), open_axis="x", open_angle=-1.48, kind="tailgate")
        tp = th.part()
        tp.add(hs_bevel(box(x_hw * 1.98, gate_h, 0.054), 0.008, 2), "paint", M(0, y_floor + gate_h * 0.5, z_hinge), tint=1)
        tp.add(box(x_hw * 1.88, gate_h * 0.88, 0.016), "plastic_black", M(0, y_floor + gate_h * 0.5, z_hinge + 0.028), flat=True)
        tp.add(box(0.14, 0.042, 0.022), "plastic_black" if body == "pickup" else "chrome", M(0, y_top - 0.08, z_hinge - 0.032), flat=True)
        if st.get("spare_tail"):
            sw_y = y_floor + gate_h * 0.55
            sw_z = z_hinge - 0.12
            tp.add(cyl(lay["rw"] * 0.88, lay["rw"] * 0.88, 0.18, 16), "tyre", M(0, sw_y, sw_z, pi / 2, 0, 0))
            tp.add(cyl(lay["rw"] * 0.54, lay["rw"] * 0.54, 0.19, 14), "steel_dark", M(0, sw_y, sw_z, pi / 2, 0, 0))

    elif tk == "side_swing":
        y_bot = lay["y_bed_floor"] + 0.02
        y_top = lay["y_roof"] - 0.03
        y_belt = _belt_y_at(lay, z_rear)
        z_hinge = _tail_z_at_x(lay, 0.0) + 0.010
        th = B.add_trunk("trunk", hinge_pos=(-x_hw, (y_bot + y_top) * 0.5, z_hinge), open_axis="y", open_angle=1.35, kind="side_swing")
        tp = th.part()
        tg = th.glass()
        tp.add(hs_bevel(box(x_hw * 1.98, y_belt - y_bot, 0.054), 0.008, 2), "paint", M(0, (y_bot + y_belt) * 0.5, z_hinge), tint=1)
        tp.add(box(x_hw * 1.82, y_belt - y_bot - 0.06, 0.016), "plastic_black", M(0, (y_bot + y_belt) * 0.5, z_hinge + 0.026), flat=True)
        for sx in (1, -1):
            tp.add(box(0.055, y_top - y_belt, 0.044), "paint", M(sx * (x_hw - 0.03), (y_belt + y_top) * 0.5, z_hinge), tint=1, flat=True)
        tp.add(box(x_hw * 1.96, 0.050, 0.044), "paint", M(0, y_top - 0.025, z_hinge), tint=1, flat=True)
        tg.add(box(x_hw * 1.72, max(0.18, y_top - y_belt - 0.06), 0.008), "glass", M(0, (y_belt + y_top) * 0.5, z_hinge), flat=True)
        tp.add(box(0.032, 0.11, 0.024), "chrome", M(x_hw - 0.10, y_belt - 0.08, z_hinge - 0.034), flat=True)
        if st.get("spare_tail"):
            sp_r = lay["rw"] * 0.92
            sp_x = 0.0 if st.get("g_wagon") else 0.12
            sp_y = y_belt - 0.02
            tp.add(cyl(sp_r, sp_r, 0.19, 16), "tyre", M(sp_x, sp_y, z_hinge - 0.11, pi / 2, 0, 0))
            tp.add(cyl(sp_r * 0.72, sp_r * 0.72, 0.21, 16), "paint" if st.get("g_wagon") else "plastic_black", M(sp_x, sp_y, z_hinge - 0.11, pi / 2, 0, 0), tint=1 if st.get("g_wagon") else 0)

    elif tk == "barn":
        y_bot = lay["y_bed_floor"] + 0.02
        y_top = lay["y_roof"] - 0.03
        y_belt = _belt_y_at(lay, z_rear)
        z_hinge = _tail_z_at_x(lay, 0.0) + 0.010
        for sfx, sx, ang in (("trunk_l", 1, -1.75), ("trunk_r", -1, 1.75)):
            th = B.add_trunk(sfx, hinge_pos=(sx * x_hw, (y_bot + y_top) * 0.5, z_hinge), open_axis="y", open_angle=ang, kind="barn")
            tp = th.part()
            half_w = x_hw - 0.006
            cx = sx * (half_w * 0.5 + 0.004)
            tp.add(hs_bevel(box(half_w, y_belt - y_bot, 0.048), 0.007, 2), "paint", M(cx, (y_bot + y_belt) * 0.5, z_hinge), tint=1)
            tp.add(box(half_w * 0.88, y_belt - y_bot - 0.06, 0.014), "plastic_black", M(cx, (y_bot + y_belt) * 0.5, z_hinge + 0.022), flat=True)
            if st.get("panel_van"):
                tp.add(hs_bevel(box(half_w, y_top - y_belt, 0.044), 0.006, 2), "paint", M(cx, (y_belt + y_top) * 0.5, z_hinge), tint=1)
            else:
                tg = th.glass()
                y_win_top_b = y_top - lay["roof_band"]
                if lay["roof_band"] > 0.0:
                    tp.add(hs_bevel(box(half_w, lay["roof_band"] + 0.02, 0.044), 0.006, 2), "paint", M(cx, y_top - lay["roof_band"] * 0.5, z_hinge), tint=1)
                for ex in (-1, 1):
                    tp.add(box(0.052, y_win_top_b - y_belt, 0.040), "paint", M(cx + ex * (half_w * 0.5 - 0.026), (y_belt + y_win_top_b) * 0.5, z_hinge), tint=1, flat=True)
                tp.add(box(half_w, 0.052, 0.040), "paint", M(cx, y_win_top_b - 0.026, z_hinge), tint=1, flat=True)
                tg.add(box(max(0.14, half_w - 0.11), max(0.18, y_win_top_b - y_belt - 0.06), 0.008), "glass", M(cx, (y_belt + y_win_top_b) * 0.5, z_hinge), flat=True)
            tp.add(box(0.024, 0.11, 0.020), "plastic_black", M(sx * 0.06, y_belt - 0.08, z_hinge - 0.028), flat=True)


# ---------------------------------------------------------------------------
# Full Hollow Interior, Dashboard, Steering & Calibrated Seats
# ---------------------------------------------------------------------------

def _build_interior(B, it, lay):
    """Build cabin carpet floor, dashboard, infotainment screen, console, pedals, rear-view mirror,
    bucket front seats + rear seats, tilted 3-spoke steering wheel, and calibrated seat anchors."""
    W = lay["W"]
    st = lay["st"]
    body = lay["body"]
    sx_d = lay["sx_d"]
    seat_y = lay["seat_y"]
    floor_y = lay["floor_y"]
    seat_z = lay["seat_z"]
    rear_z = lay["rear_z"]
    zc = lay["z_cowl"]

    # 1. Interior carpeted floor pan
    z_fw = min(zc + 0.18, seat_z + 0.68)
    z_fl_end = (rear_z - 0.25) if rear_z is not None else (seat_z - 0.30)
    cab_w = _clamp(W * 0.78, 0.92, 1.56)
    it.add(box(cab_w, 0.030, max(0.50, z_fw - z_fl_end)), "carpet", M(0, floor_y - 0.015, (z_fw + z_fl_end) * 0.5), flat=True)

    # 2. Dashboard, instrument binnacle & infotainment touchscreen
    dash_z = seat_z + CAR["wheel_c"][2] + 0.24
    dash_y = seat_y + CAR["wheel_c"][1] - 0.05
    dash_w = cab_w * 0.96
    dash_mat = "leather_tan" if st.get("two_tone_upper") else "plastic_black"
    it.add(hs_bevel(box(dash_w, 0.22, 0.28), 0.018, 2), dash_mat, M(0, dash_y, dash_z))
    it.add(hs_bevel(box(0.28, 0.11, 0.12), 0.012, 2), "plastic_black", M(sx_d, dash_y + 0.11, dash_z - 0.06))
    it.add(box(0.22, 0.065, 0.014), "#182c42", M(sx_d, dash_y + 0.105, dash_z - 0.125), flat=True)
    it.add(box(0.24, 0.14, 0.022), "alu", M(0, dash_y + 0.115, dash_z - 0.13), flat=True)
    it.add(box(0.22, 0.12, 0.012), "#142236", M(0, dash_y + 0.115, dash_z - 0.142), flat=True)

    # 3. Center console + shifter + armrest
    if lay["seats"] != 3:
        cons_len = max(0.55, (dash_z - 0.10) - (seat_z - 0.28))
        cons_z = (dash_z - 0.10 + seat_z - 0.28) * 0.5
        cons_mat = "wood_trim" if st.get("grille") in ("rr_pantheon", "bentley_mesh", "maybach_vert") else "leather_black"
        it.add(hs_bevel(box(0.20, max(0.14, seat_y - floor_y + 0.04), cons_len), 0.012, 2), cons_mat, M(0, (floor_y + seat_y + 0.02) * 0.5, cons_z))
        it.add(cyl(0.012, 0.010, 0.10, 8), "chrome", M(0, seat_y + 0.08, seat_z + 0.22, -0.18, 0, 0))
        it.add(sphere(0.022, 8, 6), "leather_black", M(0, seat_y + 0.13, seat_z + 0.20))

    # 4. Pedals & interior rear-view mirror
    for px, pw in ((sx_d - 0.07, 0.036), (sx_d + 0.02, 0.056)):
        it.add(box(pw, 0.08, 0.016), "alu", M(px, floor_y + 0.07, seat_z + CAR["foot"][1] + 0.04, 0.45, 0, 0), flat=True)
    if not lay["is_jeep_open"] or st.get("canvas_top"):
        it.add(box(0.18, 0.048, 0.018), "plastic_black", M(0, _roof_y_at(lay, lay["z_ws_top"]) - 0.08, lay["z_ws_top"] - 0.07), flat=True)

    # 5. Contoured seats & calibrated seat anchors
    seat_mat = "leather_cream" if st.get("grille") in ("rr_pantheon", "maybach_vert") else (
        "leather_tan" if body in ("coupe", "roadster", "supercar") or st.get("two_tone_upper") else "leather_black"
    )
    sw_seat = _clamp(W * 0.24, 0.36, 0.46)
    recline = CAR["recline"]

    def _add_seat(x, y, z, back_h=0.52):
        it.add(hs_bevel(box(sw_seat, 0.095, 0.44), 0.014, 2), seat_mat, M(x, y - 0.048, z + 0.02))
        ped_h = max(0.04, y - 0.095 - floor_y)
        it.add(box(sw_seat * 0.72, ped_h, 0.32), "steel_dark", M(x, floor_y + ped_h * 0.5, z), flat=True)
        bz = z - 0.20 + sin(recline) * (back_h * 0.5)
        by = y + cos(recline) * (back_h * 0.5) - 0.02
        it.add(hs_bevel(box(sw_seat * 0.94, back_h, 0.095), 0.014, 2), seat_mat, M(x, by, bz, recline, 0, 0))
        hy = min(lay["y_roof"] - 0.14, y + cos(recline) * (back_h + 0.10))
        hz = z - 0.20 + sin(recline) * (back_h + 0.10)
        it.add(hs_bevel(box(0.20, 0.15, 0.075), 0.012, 2), seat_mat, M(x, hy, hz, recline, 0, 0))

    _add_seat(sx_d, seat_y, seat_z)
    B.anchors["seat"] = (sx_d, seat_y, seat_z)
    if lay["seats"] >= 2:
        _add_seat(-sx_d, seat_y, seat_z)
        B.anchors["seat2"] = (-sx_d, seat_y, seat_z)
    if lay["seats"] == 3:
        _add_seat(0.0, seat_y, seat_z - 0.02, back_h=0.46)
        B.anchors["seat3"] = (0.0, seat_y, seat_z - 0.02)
    elif lay["seats"] >= 4 and rear_z is not None:
        _add_seat(sx_d, seat_y, rear_z, back_h=0.48)
        _add_seat(-sx_d, seat_y, rear_z, back_h=0.48)
        it.add(box(sx_d * 1.4, 0.095, 0.42), seat_mat, M(0, seat_y - 0.048, rear_z + 0.02), flat=True)
        it.add(box(sx_d * 1.3, 0.46, 0.090), seat_mat, M(0, seat_y + 0.20, rear_z - 0.24, recline, 0, 0), flat=True)
        B.anchors["seat3"] = (sx_d, seat_y, rear_z)
        B.anchors["seat4"] = (-sx_d, seat_y, rear_z)

    # 6. Tilted 3-spoke steering wheel in `B.part("steering")` (authored in world space)
    wc = CAR["wheel_c"]
    st_pos = (sx_d + wc[0], seat_y + wc[1], seat_z + wc[2])
    st_tilt = -0.35
    B.steering = dict(pos=st_pos, tilt=st_tilt)
    sw_m = M(*st_pos, st_tilt, 0, 0)
    sw = B.part("steering")
    sw.add(sweep([(0.148 * cos(t * pi / 6), 0.148 * sin(t * pi / 6), 0.0) for t in range(13)], 0.017, 8), "rubber", sw_m)
    sw.add(cyl(0.038, 0.038, 0.056, 12), "plastic_black", sw_m @ M(0, 0, 0, pi / 2, 0, 0))
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.125, 0.024, 0.016), "alu", sw_m @ M(cos(t) * 0.072, sin(t) * 0.072, 0, 0, 0, t), flat=True)


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

def build_car(B: ArticulatedVB, sp: dict):
    """Build an articulated passenger car / SUV / MPV / pickup / van / jeep / supercar into `B`."""
    lay = _car_layout(sp)
    st = lay["st"]

    _, _, it = _build_body_shell(B, lay)
    _build_doors(B, lay)
    _build_trunk(B, lay)
    _build_interior(B, it, lay)

    w_style = st.get("wheel", "alloy5")
    whitewall = bool(st.get("whitewall"))
    is_sport = w_style == "sport" or lay["body"] in ("supercar", "coupe")
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * lay["wx"], lay["rw"], lay["zf"]), lay["rw"], lay["tw"],
                steer=True, style=w_style, side=sx, show_caliper=is_sport, whitewall=whitewall, seg=16)
        B.wheel("wheel_r" + nm, (sx * lay["wx"], lay["rw"], lay["zr"]), lay["rw"], lay["tw"],
                steer=False, style=w_style, side=sx, show_caliper=is_sport, whitewall=whitewall, seg=16)
