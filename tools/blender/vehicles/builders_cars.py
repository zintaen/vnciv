"""Parametric articulated passenger car, SUV, MPV, pickup, van, vintage, jeep, and supercar builder
for packs veh_06_cars_vn through veh_13_cars_cn_ru (all 256 `car_monocoque` vehicles).

Entry point: `build_car(B: ArticulatedVB, sp: dict)`

Architecture:
  - True hollow cabin & watertight openable door/trunk/tailgate/barn apertures with 8-10mm dark shutlines.
  - Per-model & per-brand silhouette/DLO profiling (`_car_profile`) breaking all clone clusters while
    honoring catalog style flags (`round_bug`, `side_blade`, `corrugated`, `g_wagon`, `two_tone_upper`,
    `roof_two_tone`, `coupe_suv`, `fastback`, `mid_engine`, `cabover_mini`, `spare_tail`, etc.).
  - Multi-station sculpted cross-sections (`_side_section_x`), swept hoods & raked windshields,
    flying-buttress mid-engine supercars, seamless liftbacks/coupe-SUVs, and enclosed 2-door coupes.
  - Articulated doors (`hinged`, `coach`, `slide`, outward-upward dihedral `scissor`) and rear trunks
    (`decklid`, `hatch`, `tailgate`, `side_swing`, full-width `barn` doors) with lightbars attached to
    moving hatches/doors.
  - 47 brand-authentic grilles, brand-dispatched headlamps/DRLs (zero generic `sharp` fallbacks),
    calibrated interior & 3-seat cabover bench spacing, and clamped mirror/flare width within `dims_m[1]`.
"""
from __future__ import annotations

import math
from math import atan2, cos, pi, sin, sqrt
from mathutils import Matrix, Vector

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
# Parametric Helpers & Per-Model Silhouette/Detail Profile Resolver
# ---------------------------------------------------------------------------

def _clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def _lerp(a, b, t):
    return a + (b - a) * t


def _smoothstep(t):
    t = _clamp(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _smax(a, b, k=0.014):
    """C-infinity smooth maximum avoiding hard kinks at envelope transitions."""
    d = a - b
    return 0.5 * (a + b + sqrt(d * d + k * k))


def _c2_cubic_spline(knots):
    """Build a C2-continuous natural cubic spline evaluator `(y, dy/dz)` from `(z, y)` knots."""
    pts = sorted(((float(z), float(y)) for z, y in knots), key=lambda p: p[0])
    n = len(pts) - 1
    if n <= 0:
        y0 = pts[0][1] if pts else 0.0
        return lambda _z: (y0, 0.0)
    if n == 1:
        z0, y0 = pts[0]
        z1, y1 = pts[1]
        dz = max(1e-6, z1 - z0)
        m = (y1 - y0) / dz
        return lambda z: (y0 + _clamp((z - z0) / dz, 0.0, 1.0) * (y1 - y0), m)

    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    h = [max(1e-5, xs[i + 1] - xs[i]) for i in range(n)]
    # Natural cubic spline tridiagonal solve for second derivatives M[0..n]
    a = [0.0] * (n + 1)
    b = [1.0] * (n + 1)
    c = [0.0] * (n + 1)
    d = [0.0] * (n + 1)
    for i in range(1, n):
        a[i] = h[i - 1]
        b[i] = 2.0 * (h[i - 1] + h[i])
        c[i] = h[i]
        d[i] = 6.0 * ((ys[i + 1] - ys[i]) / h[i] - (ys[i] - ys[i - 1]) / h[i - 1])
    for i in range(1, n + 1):
        w = a[i] / b[i - 1] if abs(b[i - 1]) > 1e-12 else 0.0
        b[i] -= w * c[i - 1]
        d[i] -= w * d[i - 1]
    M2 = [0.0] * (n + 1)
    M2[n] = d[n] / b[n] if abs(b[n]) > 1e-12 else 0.0
    for i in range(n - 1, -1, -1):
        M2[i] = (d[i] - c[i] * M2[i + 1]) / b[i] if abs(b[i]) > 1e-12 else 0.0

    def _eval(z):
        if z <= xs[0]:
            m0 = (ys[1] - ys[0]) / h[0] - (2.0 * M2[0] + M2[1]) * h[0] / 6.0
            return ys[0], m0
        if z >= xs[n]:
            mn = (ys[n] - ys[n - 1]) / h[n - 1] + (M2[n - 1] + 2.0 * M2[n]) * h[n - 1] / 6.0
            return ys[n], mn
        lo, hi = 0, n - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if xs[mid] <= z:
                lo = mid
            else:
                hi = mid - 1
        i = lo
        hi_len = h[i]
        dx = z - xs[i]
        dxr = xs[i + 1] - z
        val = (
            M2[i] * (dxr ** 3) / (6.0 * hi_len)
            + M2[i + 1] * (dx ** 3) / (6.0 * hi_len)
            + (ys[i] / hi_len - M2[i] * hi_len / 6.0) * dxr
            + (ys[i + 1] / hi_len - M2[i + 1] * hi_len / 6.0) * dx
        )
        slope = (
            -M2[i] * (dxr * dxr) / (2.0 * hi_len)
            + M2[i + 1] * (dx * dx) / (2.0 * hi_len)
            + (ys[i + 1] - ys[i]) / hi_len
            - (M2[i + 1] - M2[i]) * hi_len / 6.0
        )
        return val, slope

    return _eval


def _pchip_cubic_spline(knots):
    """Build a C1 shape-preserving Fritsch-Carlson cubic Hermite spline evaluator `(y, dy/dz)` with zero overshoot."""
    pts = sorted(((float(z), float(y)) for z, y in knots), key=lambda p: p[0])
    n = len(pts) - 1
    if n <= 0:
        y0 = pts[0][1] if pts else 0.0
        return lambda _z: (y0, 0.0)
    if n == 1:
        z0, y0 = pts[0]
        z1, y1 = pts[1]
        dz = max(1e-6, z1 - z0)
        m = (y1 - y0) / dz
        return lambda z: (y0 + _clamp((z - z0) / dz, 0.0, 1.0) * (y1 - y0), m)

    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    h = [max(1e-5, xs[i + 1] - xs[i]) for i in range(n)]
    delta = [(ys[i + 1] - ys[i]) / h[i] for i in range(n)]
    d = [0.0] * (n + 1)
    for k in range(1, n):
        if delta[k - 1] * delta[k] > 0.0:
            w1 = 2.0 * h[k] + h[k - 1]
            w2 = h[k] + 2.0 * h[k - 1]
            d[k] = (w1 + w2) / (w1 / delta[k - 1] + w2 / delta[k])

    def _end_slope(h0, h1, d0, d1):
        val = ((2.0 * h0 + h1) * d0 - h0 * d1) / (h0 + h1) if (h0 + h1) > 1e-8 else d0
        if val * d0 <= 0.0:
            return 0.0
        if (d0 * d1 <= 0.0) and (abs(val) > 3.0 * abs(d0)):
            return 3.0 * d0
        return val

    d[0] = _end_slope(h[0], h[1], delta[0], delta[1]) if n >= 2 else delta[0]
    d[n] = _end_slope(h[n - 1], h[n - 2], delta[n - 1], delta[n - 2]) if n >= 2 else delta[n - 1]

    def _eval(z):
        if z <= xs[0]:
            return ys[0], d[0]
        if z >= xs[n]:
            return ys[n], d[n]
        lo, hi = 0, n - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if xs[mid] <= z:
                lo = mid
            else:
                hi = mid - 1
        i = lo
        hi_len = h[i]
        t = (z - xs[i]) / hi_len
        t2 = t * t
        t3 = t2 * t
        y = (
            (2.0 * t3 - 3.0 * t2 + 1.0) * ys[i]
            + (t3 - 2.0 * t2 + t) * hi_len * d[i]
            + (-2.0 * t3 + 3.0 * t2) * ys[i + 1]
            + (t3 - t2) * hi_len * d[i + 1]
        )
        dy = (
            (6.0 * t2 - 6.0 * t) * ys[i]
            + (3.0 * t2 - 4.0 * t + 1.0) * hi_len * d[i]
            + (-6.0 * t2 + 6.0 * t) * ys[i + 1]
            + (3.0 * t2 - 2.0 * t) * hi_len * d[i + 1]
        ) / hi_len
        return y, dy

    return _eval


def _car_profile(sp):
    """Derive brand- and model-specific sculptural, greenhouse, and trim traits to eliminate clone groups."""
    vid = sp["id"]
    brand = sp.get("brand", "")
    L, W, H = (float(c) for c in sp["dims_m"])
    st = sp.get("style", {})
    body = st.get("body", "sedan")
    gr = st.get("grille", "wide_slat")
    lm = st.get("lamps", "sharp")
    is_boxy = bool(st.get("boxy") or body in ("van", "jeep_open", "cabover_truck", "mini_suv"))

    # Default sculptural tuning by body class
    ws_rake_scale = 1.0
    hood_drop = 1.0
    shoulder_crease = 0.020
    rocker_tuck = 0.11
    tumblehome_off = 0.0
    c_pillar = "standard"  # standard | hofmeister | floating_black | opera | fastback | coupe_suv
    six_window = False
    lightbar_rear = bool(st.get("aero_ev") or gr in ("porsche_low", "byd_bar"))
    skidplate = bool(body in ("suv", "pickup") and st.get("side_step"))
    rear_diffuser = bool(body in ("supercar", "coupe") or st.get("quad_exhaust"))
    hood_crease = False
    air_breather = False
    double_lip_spoiler = False
    split_tailgate_cladding = False

    # --- Brand & Model-Tier Differentiation (breaks all 17 exact-clone groups & 159 near-duplicates) ---
    if vid == "car_vinfast_vf3":
        ws_rake_scale = 0.85
        c_pillar = "floating_black"
        lightbar_rear = True
        skidplate = True
    elif vid == "car_vinfast_vf5":
        c_pillar = "floating_black"
        lightbar_rear = True
    elif vid in ("car_vinfast_vf6", "car_vinfast_vf7", "car_vinfast_vf8", "car_vinfast_vf9", "car_vinfast_vfe34", "car_vinfast_ec_van", "car_vinfast_limo_green", "car_vinfast_minio_green"):
        lightbar_rear = True
        ws_rake_scale = 1.12 if vid in ("car_vinfast_vf7", "car_vinfast_vfe34") else 1.04
        hood_drop = 1.12 if vid in ("car_vinfast_vf7", "car_vinfast_vf8") else 1.0
        if vid == "car_vinfast_vf6":
            c_pillar = "floating_black"
        elif vid == "car_vinfast_vf7":
            c_pillar = "floating_black"
        elif vid == "car_vinfast_vf8":
            skidplate = True
        elif vid == "car_vinfast_vf9":
            six_window = True
            hood_crease = True
        elif vid == "car_vinfast_limo_green":
            six_window = True
    elif gr == "vf_v":
        # ICE VinFast (fadil, lux_a20, lux_sa20, president)
        lightbar_rear = vid != "car_vinfast_fadil"
        six_window = vid in ("car_vinfast_lux_a20", "car_vinfast_lux_sa20", "car_vinfast_president")
        hood_crease = vid in ("car_vinfast_lux_sa20", "car_vinfast_president")
        rear_diffuser = vid in ("car_vinfast_lux_a20", "car_vinfast_lux_sa20", "car_vinfast_president")

    # Mercedes-Benz
    if brand == "Mercedes-Benz":
        tumblehome_off = -0.015
        if vid == "car_merc_s_class":
            six_window = True
            ws_rake_scale = 1.10
            hood_crease = True
            skidplate = False
        elif vid == "car_merc_e_class":
            ws_rake_scale = 1.06
            rear_diffuser = True
        elif vid == "car_merc_maybach":
            six_window = True
            c_pillar = "opera"
            ws_rake_scale = 1.08
        elif vid == "car_merc_gla":
            ws_rake_scale = 1.18
            hood_drop = 1.15
            tumblehome_off = -0.025
            c_pillar = "floating_black"
            rear_diffuser = True
        elif vid == "car_merc_glc":
            six_window = True
            shoulder_crease = 0.026
            skidplate = True
        elif vid == "car_merc_gle":
            six_window = True
            c_pillar = "floating_black"
            skidplate = True
        elif vid == "car_merc_gls":
            six_window = True
            skidplate = True
            hood_crease = True
        elif vid == "car_merc_g_class":
            ws_rake_scale = 0.55
            hood_drop = 0.25
            shoulder_crease = 0.008
            six_window = True
            hood_crease = True

    # BMW & MINI
    elif "BMW" in brand or "MINI" in brand:
        c_pillar = "hofmeister"
        shoulder_crease = 0.025
        if vid in ("car_bmw_5", "car_bmw_6", "car_bmw_7", "car_bmw_x3", "car_bmw_x5", "car_bmw_x7", "car_bmw_ix"):
            six_window = True
        if vid in ("car_bmw_8", "car_bmw_6", "car_bmw_4", "car_bmw_i4"):
            ws_rake_scale = 1.18
            hood_drop = 1.16
            tumblehome_off = -0.02
            rear_diffuser = True
        if vid in ("car_bmw_8", "car_bmw_6", "car_bmw_m3", "car_bmw_x3", "car_bmw_x5", "car_bmw_x6"):
            air_breather = True
        if vid == "car_bmw_m3":
            hood_crease = True
        if vid in ("car_bmw_x1", "car_bmw_x3", "car_bmw_x5", "car_bmw_x7"):
            skidplate = True
        if vid == "car_bmw_x1":
            c_pillar = "floating_black"
        if vid == "car_bmw_x3":
            hood_crease = True
        if vid in ("car_bmw_x6", "car_bmw_6"):
            rear_diffuser = True
            double_lip_spoiler = True
        if vid == "car_mini_cooper":
            c_pillar = "floating_black"
            ws_rake_scale = 0.85
            hood_drop = 1.25
            tumblehome_off = -0.025

    # Audi
    elif brand == "Audi":
        shoulder_crease = 0.030  # tornado line
        if vid in ("car_audi_a6", "car_audi_a8", "car_audi_a7", "car_audi_q5", "car_audi_q7", "car_audi_etron"):
            six_window = True
        if vid in ("car_audi_a7", "car_audi_a8", "car_audi_q8", "car_audi_etron"):
            lightbar_rear = True
        if vid in ("car_audi_a4", "car_audi_a5", "car_audi_a7", "car_audi_tt"):
            ws_rake_scale = 1.14
            hood_drop = 1.14
        if vid == "car_audi_a4":
            rear_diffuser = True
            skidplate = True
        if vid in ("car_audi_q3", "car_audi_q5", "car_audi_q7", "car_audi_q8"):
            skidplate = True
            if vid == "car_audi_q3":
                tumblehome_off = -0.015
                c_pillar = "floating_black"
            elif vid == "car_audi_q5":
                hood_crease = True
                rear_diffuser = True
            elif vid == "car_audi_q7":
                hood_crease = True
        if vid == "car_audi_a8":
            hood_crease = True

    # Toyota
    elif brand == "Toyota":
        if vid in ("car_toyota_camry", "car_toyota_innova", "car_toyota_fortuner", "car_toyota_land_cruiser", "car_toyota_prado", "car_toyota_granvia", "car_toyota_alphard"):
            six_window = True
        if vid == "car_toyota_vios":
            ws_rake_scale = 1.16
            hood_drop = 1.18
        elif vid == "car_toyota_corolla_altis":
            ws_rake_scale = 1.20
            hood_drop = 1.22
            shoulder_crease = 0.028
        elif vid == "car_toyota_camry":
            ws_rake_scale = 1.15
            rear_diffuser = True
            shoulder_crease = 0.028
        elif vid == "car_toyota_fortuner":
            c_pillar = "floating_black"
            skidplate = True
            hood_crease = True
        elif vid == "car_toyota_granvia":
            c_pillar = "floating_black"
            skidplate = True
        elif vid == "car_toyota_hiace":
            c_pillar = "standard"
            ws_rake_scale = 0.80

    # Honda / Mazda / Mitsubishi / Hyundai / Kia
    elif brand == "Honda":
        ws_rake_scale = 1.15
        hood_drop = 1.18
        if vid in ("car_honda_accord", "car_honda_crv", "car_honda_jazz"):
            six_window = True
        if vid in ("car_honda_civic", "car_honda_hrv", "car_honda_brio"):
            c_pillar = "floating_black"
        if vid == "car_honda_brio":
            rear_diffuser = True
    elif brand == "Mazda":
        ws_rake_scale = 1.22
        hood_drop = 1.24
        tumblehome_off = -0.025
        shoulder_crease = 0.028
        if vid in ("car_mazda_6", "car_mazda_cx8"):
            six_window = True
        if vid in ("car_mazda_3", "car_mazda_cx5"):
            rear_diffuser = True
        if vid == "car_mazda_cx8":
            skidplate = True
            hood_crease = True
    elif brand == "Subaru":
        if vid == "car_subaru_forester":
            hood_crease = True
            skidplate = True
        elif vid == "car_subaru_xv":
            c_pillar = "floating_black"
    elif brand == "Daewoo":
        if vid == "car_daewoo_leganza":
            six_window = True
        elif vid == "car_daewoo_matiz":
            skidplate = True
    elif brand == "Mitsubishi":
        if vid in ("car_mitsu_xpander", "car_mitsu_pajero_sport", "car_mitsu_pajero", "car_mitsu_delica"):
            six_window = True
        if vid == "car_mitsu_xpander":
            c_pillar = "floating_black"
            ws_rake_scale = 1.20
    elif brand == "Hyundai":
        if vid in ("car_hyundai_sonata", "car_hyundai_palisade", "car_hyundai_santafe", "car_hyundai_tucson"):
            six_window = True
        if vid in ("car_hyundai_i10", "car_hyundai_venue", "car_hyundai_starex"):
            c_pillar = "floating_black"
        if vid == "car_hyundai_starex":
            double_lip_spoiler = True
        if vid in ("car_hyundai_elantra", "car_hyundai_sonata", "car_hyundai_ioniq6"):
            ws_rake_scale = 1.22
            hood_drop = 1.22
            lightbar_rear = True
        if vid in ("car_hyundai_ioniq5", "car_hyundai_ioniq6"):
            lightbar_rear = True
            shoulder_crease = 0.032
    elif brand == "Kia":
        if vid in ("car_kia_k5", "car_kia_sorento", "car_kia_carnival", "car_kia_ev9"):
            six_window = True
        if vid in ("car_kia_k3", "car_kia_k5", "car_kia_ev6", "car_kia_sportage"):
            lightbar_rear = True
        if vid in ("car_kia_k3", "car_kia_k5"):
            ws_rake_scale = 1.18 if vid == "car_kia_k3" else 1.22
            hood_drop = 1.18
            rear_diffuser = vid == "car_kia_k3"
        if vid in ("car_kia_seltos", "car_kia_carnival"):
            c_pillar = "floating_black"

    # European (Peugeot, Renault, Skoda, Fiat, VW, Porsche, Exotic)
    elif brand == "Peugeot":
        shoulder_crease = 0.026
        if vid in ("car_peugeot_307", "car_peugeot_5008", "car_peugeot_traveller"):
            six_window = True
        if vid == "car_peugeot_307":
            ws_rake_scale = 1.28
            double_lip_spoiler = True
            skidplate = True
        if vid in ("car_peugeot_2008", "car_peugeot_3008", "car_peugeot_408"):
            c_pillar = "floating_black"
            skidplate = True
    elif brand == "Renault":
        if vid in ("car_renault_megane", "car_renault_talisman", "car_renault_koleos"):
            six_window = vid == "car_renault_koleos"
            lightbar_rear = True
        if vid in ("car_renault_clio", "car_renault_kaptur"):
            c_pillar = "floating_black"
        if vid == "car_renault_arkana":
            ws_rake_scale = 1.16
            lightbar_rear = True
            skidplate = True
    elif brand == "Škoda":
        shoulder_crease = 0.028
        if vid == "car_skoda_kodiaq":
            six_window = True
            skidplate = True
            hood_crease = True
    elif brand == "Fiat":
        if st.get("round_bug"):
            ws_rake_scale = 0.95
            hood_drop = 1.30
            tumblehome_off = -0.028
    elif brand == "Volkswagen":
        shoulder_crease = 0.026
        if vid in ("car_vw_touareg", "car_vw_teramont", "car_vw_sharan", "car_vw_passat"):
            six_window = True
        if vid in ("car_vw_touareg", "car_vw_teramont"):
            skidplate = True
        if vid == "car_vw_touareg":
            ws_rake_scale = 1.12
            lightbar_rear = True
    elif brand == "Porsche":
        ws_rake_scale = 1.22
        hood_drop = 1.32
        tumblehome_off = -0.030
        lightbar_rear = True
        if vid == "car_porsche_cayenne":
            six_window = True
            skidplate = True
            double_lip_spoiler = True
        elif vid == "car_porsche_macan":
            split_tailgate_cladding = True
            rear_diffuser = True

    # Russian & Chinese & USA
    elif vid in ("car_uaz_hunter", "car_bac_kinh_bj212"):
        ws_rake_scale = 0.65
        if vid == "car_bac_kinh_bj212":
            hood_crease = True
            skidplate = True
    elif vid in ("car_omoda_c5", "car_jetour_dashing"):
        lightbar_rear = True
        if vid == "car_omoda_c5":
            c_pillar = "floating_black"
            ws_rake_scale = 1.18
            tumblehome_off = -0.025
        else:
            shoulder_crease = 0.034
            rear_diffuser = True
            double_lip_spoiler = True
            skidplate = True
    elif brand == "Ford":
        if vid == "car_ford_explorer":
            c_pillar = "floating_black"
            six_window = True
            skidplate = True
        elif vid == "car_ford_mustang":
            ws_rake_scale = 1.24
            hood_drop = 1.15
            rear_diffuser = True
            hood_crease = True
        elif vid == "car_ford_focus":
            rear_diffuser = True
            skidplate = True
    elif brand == "Chevrolet":
        if vid == "car_chevy_camaro":
            shoulder_crease = 0.032
            tumblehome_off = -0.028
            rear_diffuser = True
    elif brand in ("Rolls-Royce", "Bentley", "Aston Martin", "Lamborghini", "Ferrari", "Maserati"):
        if vid == "car_rollsroyce_phantom":
            six_window = True
            c_pillar = "opera"
            ws_rake_scale = 0.72
        elif vid in ("car_lamborghini_huracan", "car_ferrari_488"):
            ws_rake_scale = 1.32
            hood_drop = 1.45
            shoulder_crease = 0.034
            air_breather = True
        elif vid == "car_aston_martin_db11":
            ws_rake_scale = 1.24
            hood_drop = 1.26
            air_breather = True

    # Classic vintage check (omit modern shark-fin / floating infotainment screen on pre-1996 classics)
    era = sp.get("era", "")
    is_vintage = vid in ("car_chien_thang", "car_la_dalat", "car_uaz_hunter", "car_bac_kinh_bj212", "car_chevy_impala", "car_daewoo_cielo") or era.startswith(("195", "196", "197", "198"))

    # Comprehensive SUV / MPV roof rails coverage (catches xpander, fortuner, crv, tucson, santafe, sorento, cx5, cx8, vf7, vf8, vf9, g_class, etc.)
    has_roof_rails = bool(
        st.get("roof_rails")
        or (
            body in ("suv", "wagon")
            and not st.get("open_top")
            and vid not in ("car_daihatsu_terios", "car_audi_q2", "car_hyundai_kona", "car_hyundai_venue", "car_kia_sonet", "car_renault_kaptur", "car_suzuki_grand_vitara")
        )
        or vid in (
            "car_mitsu_xpander", "car_vinfast_vf6", "car_vinfast_vf7", "car_vinfast_vf8", "car_vinfast_vf9",
            "car_vinfast_vfe34", "car_vinfast_limo_green", "car_merc_g_class", "car_ford_ranger", "car_vw_amarok",
            "car_toyota_veloz", "car_suzuki_ertiga", "car_kia_carnival", "car_bmw_ix", "car_audi_etron",
            "car_peugeot_2008", "car_peugeot_3008", "car_porsche_cayenne", "car_porsche_macan", "car_ford_territory",
        )
    )
    is_sport_trim = bool(
        body in ("supercar", "coupe", "roadster")
        or rear_diffuser
        or st.get("spoiler")
        or st.get("quad_exhaust")
        or st.get("wheel") == "sport"
        or st.get("fastback")
    )
    is_suv_trim = bool(
        skidplate
        or body in ("suv", "mini_suv", "pickup", "crossover", "mpv")
    )

    return {
        "ws_rake_scale": ws_rake_scale,
        "hood_drop": hood_drop,
        "shoulder_crease": shoulder_crease,
        "rocker_tuck": rocker_tuck,
        "tumblehome_off": tumblehome_off,
        "c_pillar": c_pillar,
        "six_window": six_window,
        "lightbar_rear": lightbar_rear,
        "skidplate": skidplate,
        "rear_diffuser": rear_diffuser,
        "hood_crease": hood_crease,
        "air_breather": air_breather,
        "double_lip_spoiler": double_lip_spoiler,
        "split_tailgate_cladding": split_tailgate_cladding,
        "has_roof_rails": has_roof_rails,
        "is_sport_trim": is_sport_trim,
        "is_suv_trim": is_suv_trim,
        "is_vintage": is_vintage,
        "is_mini": vid == "car_mini_cooper",
        "is_minio": vid == "car_vinfast_minio_green",
        "is_round_bug": bool(st.get("round_bug")),
        "is_g_wagon": bool(st.get("g_wagon")),
        "is_corrugated": bool(st.get("corrugated")),
        "is_911": vid == "car_porsche_911",
        "is_huracan": vid == "car_lamborghini_huracan",
        "is_r8": vid == "car_audi_r8",
        "is_vf3": vid == "car_vinfast_vf3",
        "is_vf9": vid == "car_vinfast_vf9",
        "is_mustang": vid == "car_ford_mustang",
        "is_m3": vid == "car_bmw_m3",
        "is_x6": vid == "car_bmw_x6",
        "is_fortuner": vid == "car_toyota_fortuner",
        "is_ioniq5": vid == "car_hyundai_ioniq5",
        "is_ioniq6": vid == "car_hyundai_ioniq6",
        "is_bj212": vid == "car_bac_kinh_bj212",
        "is_boxy_real": is_boxy and not ("mini" in vid or st.get("round_bug")),
        "has_whip_antenna": bool(
            is_vintage
            or vid in (
                "car_hyundai_i10", "car_vinfast_fadil", "car_vinfast_ec_van", "car_vinfast_minio_green",
                "car_kia_morning", "car_kia_picanto", "car_toyota_wigo", "car_honda_brio",
                "car_suzuki_celerio", "car_suzuki_alto", "car_suzuki_swift", "car_mitsu_mirage",
                "car_mitsu_attrage", "car_chevy_spark", "car_daewoo_matiz", "car_fiat_500",
                "car_toyota_hiace", "car_ford_transit", "car_peugeot_partner", "car_peugeot_expert",
                "car_fiat_doblo", "car_hyundai_starex", "car_suzuki_ertiga", "car_toyota_avanza",
                "car_renault_clio",
            )
        ),
    }


def _car_layout(sp):
    """Compute world-space coordinates, apertures, rear closure geometry, and ergonomics from spec."""
    L, W, H = (float(c) for c in sp["dims_m"])
    wb = float(sp["wheelbase_m"])
    cl = float(sp.get("clearance_m", 0.16))
    rw = float(sp["wheel_r"])
    st = sp.get("style", {})
    prof = _car_profile(sp)
    body = st.get("body", "sedan")
    doors = tuple(st.get("doors", ("fl", "fr", "rl", "rr")))
    has_rear_doors = any(d.startswith("r") for d in doors)
    seats = int(sp.get("seats", 4))
    trunk_kind = st.get("trunk", "decklid")

    is_cabover = bool(st.get("cabover_mini") or body == "cabover_truck")
    is_mid_engine = bool(body == "supercar" or st.get("mid_engine"))
    is_open_top = bool(st.get("open_top") or body == "roadster")
    is_jeep_open = bool(body == "jeep_open")
    is_round_bug = prof["is_round_bug"]
    is_mini = prof["is_mini"]
    is_boxy = bool(prof["is_boxy_real"])

    h0 = _clamp(cl, 0.09, rw * 0.85)
    ovh = max(0.40, L - wb)
    if is_cabover:
        front_ovh = _clamp(ovh * 0.36, 0.52, 0.86)
        zf = L * 0.5 - front_ovh
    elif body in ("pickup", "van") or st.get("panel_van"):
        zf = L * 0.5 - ovh * 0.42
    elif st.get("long_hood"):
        zf = L * 0.5 - ovh * 0.44
    else:
        zf = L * 0.5 - ovh * 0.48
    zr = zf - wb

    ar = rw + _clamp(rw * 0.16, 0.044, 0.066)
    tw = _clamp(W * 0.125, 0.16, 0.27)
    wx = W * 0.5 - tw * 0.5 - 0.022

    # Beltline height (raised cleanly on cabover trucks to avoid giant aquarium glass)
    y_door0 = h0 + _clamp(H * 0.052, 0.048, 0.095)
    if body == "supercar" or st.get("wedge"):
        y_belt = H * 0.68
    elif body in ("coupe", "roadster"):
        y_belt = H * 0.685
    elif body == "mpv":
        y_belt = H * 0.605
    elif body == "van":
        y_belt = H * 0.565
    elif is_cabover:
        y_belt = H * 0.56
    elif body == "jeep_open":
        y_belt = H * 0.555
    elif body in ("suv", "mini_suv", "pickup", "crossover"):
        y_belt = H * 0.645
    else:
        y_belt = H * 0.66
    y_belt = max(y_belt, y_door0 + 0.34, rw + ar * 0.54)
    y_arch_top = max(y_belt, rw + ar + 0.042)

    # Front nose height (sloped hood drop for sleek automotive proportions)
    if st.get("wedge"):
        base_nose_r = 0.52
    elif body == "supercar" or (body in ("coupe", "roadster") and st.get("grille") in ("porsche_low", "ferrari_wide", "lambo_y")):
        base_nose_r = 0.58
    elif st.get("grille") == "porsche_low" and body in ("sedan", "hatch", "wagon", "crossover"):
        base_nose_r = 0.68
    elif st.get("grille") == "porsche_low" and body in ("suv", "mini_suv"):
        base_nose_r = 0.78
    elif body in ("sedan", "hatch", "coupe", "roadster", "wagon", "crossover"):
        base_nose_r = 0.74
    elif body in ("suv", "mini_suv", "pickup", "mpv"):
        base_nose_r = 0.84
    elif is_cabover:
        base_nose_r = 0.92
    else:
        base_nose_r = 0.88
    nose_ratio = _clamp(base_nose_r / max(0.82, prof["hood_drop"] ** 0.45), 0.48, 0.94)
    if prof["is_g_wagon"]:
        nose_ratio = 0.96
    y_nose = max(h0 + 0.21, y_belt * nose_ratio)

    y_roof = H - 0.024

    # Greenhouse tumblehome
    if is_boxy:
        roof_w_ratio = 0.84
    elif body in ("mpv", "suv", "pickup", "wagon"):
        roof_w_ratio = 0.76
    elif st.get("coupe_suv") or st.get("fastback") or body in ("coupe", "supercar"):
        roof_w_ratio = 0.69
    else:
        roof_w_ratio = 0.73
    roof_w_ratio = _clamp(roof_w_ratio + prof["tumblehome_off"], 0.65, 0.86)

    # Plan-view nose / tail curve depth & spare-tail rear body inset (keeps spare wheel inside dims_m[0])
    if is_round_bug:
        nose_sweep = 0.19
        tail_sweep = 0.13
    elif prof["is_911"]:
        nose_sweep = 0.22
        tail_sweep = 0.135
    elif prof["is_huracan"]:
        nose_sweep = 0.24
        tail_sweep = 0.085
    elif is_mini:
        nose_sweep = 0.15
        tail_sweep = 0.075
    elif is_boxy or is_cabover:
        nose_sweep = 0.036
        tail_sweep = 0.026
    elif body in ("supercar", "coupe", "roadster") or st.get("wedge"):
        nose_sweep = 0.19
        tail_sweep = 0.080
    else:
        nose_sweep = 0.14
        tail_sweep = 0.068

    rear_inset = 0.078 if st.get("spare_tail") else 0.0

    # Cowl & windshield header Z (authentic automotive rake!)
    if is_cabover:
        z_cowl = L * 0.5 - 0.20
        z_ws_top = z_cowl - _clamp(H * 0.12, 0.20, 0.28)
    elif body == "van" or st.get("panel_van"):
        z_cowl = min(L * 0.5 - 0.48, zf + 0.16)
        z_ws_top = z_cowl - _clamp(0.42 * prof["ws_rake_scale"], 0.30, 0.50)
    elif body == "mpv":
        z_cowl = min(L * 0.5 - 0.56, zf + 0.06)
        z_ws_top = z_cowl - _clamp(0.46 * prof["ws_rake_scale"], 0.36, 0.60)
    elif is_jeep_open or prof["is_g_wagon"]:
        z_cowl = zf - ar * 0.78
        z_ws_top = z_cowl - (0.24 if st.get("corrugated") else 0.20)
    elif is_mid_engine:
        z_cowl = zf - ar * 0.08
        z_ws_top = z_cowl - _clamp(0.64 * prof["ws_rake_scale"], 0.54, 0.78)
    elif st.get("long_hood"):
        z_cowl = zf - ar * 1.28
        z_ws_top = z_cowl - _clamp(0.54 * prof["ws_rake_scale"], 0.46, 0.66)
    else:
        z_cowl = zf - ar * (0.76 if L < 3.45 else 0.90)
        if is_boxy:
            base_rake = 0.30
        elif body == "hatch":
            base_rake = 0.45
        elif body in ("suv", "mini_suv", "pickup", "crossover"):
            base_rake = 0.48
        elif body == "coupe" or st.get("fastback"):
            base_rake = 0.58
        else:
            base_rake = 0.54
        ws_rake = _clamp(base_rake * prof["ws_rake_scale"], 0.26, 0.70)
        if L < 3.45:
            ws_rake = min(ws_rake, 0.34)
        z_ws_top = z_cowl - ws_rake

    # Door apertures
    if is_cabover:
        # Place z_df1 behind/at front wheel center so front cab fender is fully intact (0.50-0.82m)
        z_df1 = min(z_cowl - 0.16, zf - 0.02)
        z_door_end = max(zr + ar + 0.12, z_df1 - _clamp(wb * 0.38, 0.78, 0.96))
    elif has_rear_doors:
        z_df1 = min(z_cowl - 0.02, zf - ar - 0.03)
        if body == "pickup":
            z_door_end = max(zr + ar + 0.08, z_df1 - 1.95)
        else:
            # Keep rear door cut at the forward wheel-arch shoulder so upper arch curve remains continuous
            z_door_end = max(-L * 0.5 + rear_inset + 0.42, zr + ar * 0.68)
            if z_df1 - z_door_end < 1.44:
                z_door_end = max(-L * 0.5 + rear_inset + 0.42, zr + ar - 0.26)
        if z_df1 - z_door_end < 1.36:
            z_df1 = min(zf - ar * 0.65, z_door_end + 1.40)
    else:
        z_df1 = min(z_cowl - 0.02, zf - ar - 0.03)
        if body in ("van", "pickup"):
            z_door_end = max(zr + ar + 0.10, z_df1 - 0.95)
        else:
            z_door_end = max(zr + ar + 0.02, z_df1 - _clamp(wb * 0.46, 0.86, 1.16))

    if has_rear_doors:
        bp = 0.002
        span = z_df1 - z_door_end - bp
        dw_f = span * 0.52
        z_df0 = z_df1 - dw_f
        z_dr1 = z_df0 - bp
        z_dr0 = z_door_end
    else:
        z_df0 = z_door_end
        z_dr1 = z_dr0 = z_df0

    z_rear = -L * 0.50 + rear_inset + tail_sweep
    is_coupe_suv = bool(st.get("coupe_suv"))
    is_fastback = bool(st.get("fastback") or body == "coupe" or prof["is_911"])
    is_liftback = bool(trunk_kind == "hatch" and (is_fastback or is_coupe_suv) and not is_mid_engine)

    # Roof rear & cab back
    if is_open_top:
        z_roof_rear = z_ws_top - 0.10
        z_cab_back = z_door_end - 0.16
    elif body in ("pickup", "cabover_truck"):
        if st.get("cabover_mini") and seats >= 4:
            z_cab_back = z_df0 - 0.78
        else:
            z_cab_back = z_door_end - 0.12
        z_roof_rear = z_cab_back + 0.04
    elif prof["is_911"]:
        z_roof_rear = z_ws_top - 0.56
        z_cab_back = max(z_rear + 0.58, zr - 0.42)
    elif is_mid_engine:
        z_roof_rear = z_door_end - 0.10
        z_cab_back = z_roof_rear - 0.08
    elif is_round_bug:
        z_roof_rear = -L * 0.5 + 0.52
        z_cab_back = z_roof_rear
    elif is_coupe_suv:
        z_roof_rear = -L * 0.5 + _clamp(L * 0.195, 0.80, 0.96)
        z_cab_back = z_rear + 0.030
    elif is_liftback:
        if body == "coupe":
            # Long-hood fastback coupes (e.g. AMG GT): compact cab transitioning smoothly into long fastback hatch
            z_roof_rear = max(zr + 0.20, min(z_ws_top - 0.52, -L * 0.5 + 1.48 if st.get("long_hood") else -L * 0.5 + 1.24))
        else:
            z_roof_rear = -L * 0.5 + _clamp(L * 0.225, 0.96, 1.14)
        z_cab_back = z_rear + 0.030
    elif body in ("hatch", "mini_suv", "van", "wagon", "jeep_open"):
        z_roof_rear = -L * 0.5 + rear_inset + (0.18 if body == "van" else 0.28)
        z_cab_back = z_roof_rear
    elif body == "mpv":
        z_roof_rear = -L * 0.5 + rear_inset + 0.28
        z_cab_back = z_roof_rear
    elif body in ("suv", "crossover"):
        z_roof_rear = -L * 0.5 + rear_inset + 0.32
        z_cab_back = z_roof_rear
    elif is_fastback:
        if body == "coupe" and seats <= 2:
            z_roof_rear = max(zr + 0.22, min(z_ws_top - 0.62, -L * 0.5 + 1.56))
            z_cab_back = max(z_rear + 0.44, zr - 0.56)
        else:
            z_roof_rear = max(zr + 0.08, -L * 0.5 + (1.22 if body == "coupe" else 1.06))
            z_cab_back = -L * 0.5 + 0.38
    else:  # classic 3-box sedan
        z_roof_rear = -L * 0.5 + 1.10
        z_cab_back = -L * 0.5 + 0.54

    # Bed floor height (pickups) or trunk floor height
    if body in ("pickup", "cabover_truck"):
        y_bed_floor = max(y_door0 + 0.14, rw * 1.38)
        y_bed_top = max(y_bed_floor + 0.34, y_belt - 0.03)
    else:
        y_bed_floor = max(y_door0 + 0.11, h0 + rw * 0.60)
        y_bed_top = y_belt

    # Seat vertical & longitudinal calibration (guaranteed headroom & dash clearance!)
    if body == "supercar" or st.get("wedge"):
        target_sy = 0.220
    elif body in ("coupe", "roadster"):
        target_sy = 0.345
    elif body in ("sedan", "hatch", "wagon"):
        target_sy = 0.435
    elif body in ("crossover", "mini_suv"):
        target_sy = 0.525
    elif body in ("suv", "mpv", "pickup", "jeep_open"):
        target_sy = 0.620
    elif body == "van" and st.get("high_roof"):
        target_sy = 0.840
    else:
        target_sy = 0.720

    # Canvas-top jeeps (like La Dalat) are closed overhead and need full >= 8cm headroom
    has_closed_roof = not is_open_top and not (is_jeep_open and not st.get("canvas_top"))
    max_sy = (H - 0.900 if body == "supercar" else H - 0.865) if has_closed_roof else (H - 0.68)
    seat_y = max(h0 + 0.110, min(target_sy, max_sy))
    floor_y = max(h0 + 0.025, seat_y - 0.105)

    z_steer_max = z_cowl - (0.08 if is_cabover else 0.14)
    z_head_max = z_ws_top - (0.06 if has_closed_roof and not is_cabover else -0.10)
    if seats >= 4:
        if body in ("pickup", "cabover_truck"):
            rear_min = z_cab_back + 0.26
        elif has_rear_doors:
            rear_min = max(-L * 0.5 + rear_inset + 0.44, z_dr0 + 0.14)
        else:
            rear_min = max(-L * 0.5 + rear_inset + 0.44, z_df0 - 0.42)
        seat_z = min(z_steer_max - 0.33, z_head_max, (z_df1 + z_df0) * 0.5 - 0.08)
        rear_z = max(rear_min, seat_z - 0.76)
        if seat_z - rear_z < 0.60:
            seat_z = min(z_steer_max - 0.30, rear_z + 0.64)
    else:
        seat_z = min(z_steer_max - 0.33, z_head_max, (z_df1 + z_df0) * 0.5 - 0.08)
        rear_z = None

    # 3-seat cabover bench (e.g. Canter 3.1) needs wider driver offset so center cushion never overlaps
    if seats == 3:
        sx_d = _clamp(W * 0.255, 0.37, 0.46)
    else:
        sx_d = _clamp(W * 0.21, 0.295, 0.42)

    vid = sp["id"]
    is_ev = bool(
        st.get("aero_ev")
        or (
            st.get("grille") in ("vf_v", "ev_pixel", "byd_bar")
            and vid not in ("car_vinfast_fadil", "car_vinfast_lux_a20", "car_vinfast_lux_sa20", "car_vinfast_president")
        )
        or "etron" in vid
        or "taycan" in vid
        or "byd_" in vid
        or vid.startswith("car_bmw_i")
        or vid.startswith("car_merc_eq")
        or "ioniq" in vid
        or "ev6" in vid
        or "ev9" in vid
    )

    roof_band = 0.22 if (body == "van" and st.get("high_roof")) else 0.0
    if is_mid_engine and not is_open_top:
        z_trunk_hinge = z_roof_rear - 0.01
    elif is_open_top:
        z_trunk_hinge = min(z_cab_back - 0.25, z_rear + 0.62)
    else:
        z_trunk_hinge = z_cab_back - 0.01

    return {
        "id": sp["id"], "brand": sp.get("brand", ""), "L": L, "W": W, "H": H, "wb": wb,
        "h0": h0, "rw": rw, "ar": ar, "tw": tw, "wx": wx,
        "zf": zf, "zr": zr, "body": body, "st": st, "prof": prof,
        "doors": doors, "trunk": trunk_kind, "has_rear_doors": has_rear_doors, "seats": seats,
        "is_ev": is_ev, "is_boxy": is_boxy, "is_cabover": is_cabover, "is_mid_engine": is_mid_engine,
        "is_open_top": is_open_top, "is_jeep_open": is_jeep_open, "is_round_bug": is_round_bug,
        "is_mini": is_mini, "is_coupe_suv": is_coupe_suv, "is_fastback": is_fastback, "is_liftback": is_liftback,
        "rear_inset": rear_inset, "roof_band": roof_band,
        "y_door0": y_door0, "y_belt": y_belt, "y_arch_top": y_arch_top, "y_nose": y_nose,
        "y_roof": y_roof, "y_bed_floor": y_bed_floor, "y_bed_top": y_bed_top,
        "roof_w_ratio": roof_w_ratio, "nose_sweep": nose_sweep, "tail_sweep": tail_sweep,
        "z_cowl": z_cowl, "z_ws_top": z_ws_top, "z_roof_rear": z_roof_rear, "z_cab_back": z_cab_back,
        "z_trunk_hinge": z_trunk_hinge, "z_rear": z_rear,
        "z_df1": z_df1, "z_df0": z_df0, "z_dr1": z_dr1, "z_dr0": z_dr0, "z_door_end": z_door_end,
        "seat_y": seat_y, "floor_y": floor_y, "seat_z": seat_z, "rear_z": rear_z, "sx_d": sx_d,
        "gap": 0.0045,
    }


def _arch_y(lay, z, base_lo=None):
    """Wheel arch cutout height at longitudinal coordinate z."""
    lo = lay["y_door0"] if base_lo is None else base_lo
    ar = lay["ar"]
    rw = lay["rw"]
    for wz in (lay["zf"], lay["zr"]):
        dz = abs(z - wz)
        if dz < ar * 0.995:
            lo = max(lo, rw + sqrt(max(0.0, ar * ar - dz * dz)))
    return lo


def _taper_at(lay, z):
    """Plan-view half-width factor in [0.78, 1.01] and clamped arch flare along z."""
    L = lay["L"]
    zf, zr = lay["zf"], lay["zr"]
    body = lay["body"]
    st = lay["st"]
    is_boxy = lay["is_boxy"]
    if lay["is_round_bug"]:
        t_front, t_rear = 0.78, 0.80
    elif lay["is_mini"] or lay["prof"].get("is_minio"):
        t_front, t_rear = 0.83, 0.87
    elif is_boxy or lay["is_cabover"]:
        t_front, t_rear = 0.94, 0.95
    elif lay["prof"]["is_911"]:
        t_front, t_rear = 0.80, 0.825
    elif lay["prof"].get("is_huracan"):
        t_front, t_rear = 0.77, 0.90
    elif st.get("wedge") or body == "supercar":
        t_front, t_rear = 0.81, 0.895
    else:
        t_front, t_rear = 0.85, 0.87

    if z > zf:
        u = _clamp((z - zf) / max(0.05, L * 0.5 - zf), 0.0, 1.0)
        taper = _lerp(1.0, t_front, u ** 1.25)
    elif z < zr:
        u = _clamp((zr - z) / max(0.05, zr - (-L * 0.5)), 0.0, 1.0)
        taper = _lerp(1.0, t_rear, u ** 1.25)
    else:
        taper = 1.0

    # Gentle coke-bottle waist inward pull between front and rear wheel arches
    waist = 0.0
    if zr < z < zf:
        u_w = _clamp((z - zr) / max(0.20, zf - zr), 0.0, 1.0)
        bell = sin(u_w * pi) ** 1.45
        if lay["is_boxy"] or lay["is_cabover"]:
            w_amp = 0.004
        elif lay["W"] < 1.65:
            w_amp = 0.007
        elif body in ("supercar", "coupe", "roadster") or lay["prof"]["is_911"] or lay["prof"]["is_sport_trim"]:
            w_amp = 0.017
        else:
            w_amp = 0.012
        waist = w_amp * bell

    # Pronounced smooth flared wheel-arch haunches kept strictly within dims_m[1]
    flare = 0.0
    if not lay["prof"]["is_g_wagon"]:
        span_f = lay["ar"] * 1.42
        for wz in (zf, zr):
            dz = abs(z - wz)
            if dz < span_f:
                if lay["is_boxy"] or lay["is_cabover"]:
                    amt = 0.011
                elif body in ("supercar", "coupe", "roadster") or lay["prof"]["is_911"] or lay["prof"]["is_sport_trim"]:
                    amt = 0.025
                elif body in ("suv", "mini_suv", "pickup", "crossover"):
                    amt = 0.022
                else:
                    amt = 0.017
                if wz == zr and (body in ("supercar", "coupe") or lay["prof"]["is_911"]):
                    amt += 0.011
                flare += amt * (_smoothstep(1.0 - dz / span_f) ** 1.12)
    return taper, flare, waist


def _belt_y_at(lay, z):
    """Continuous outer beltline / hood / deck / rear-haunch shoulder height at z."""
    L = lay["L"]
    yb = lay["y_belt"]
    yn = lay["y_nose"]
    zc = lay["z_cowl"]
    st = lay["st"]
    body = lay["body"]

    if z > zc:
        z_front = L * 0.50 - lay["nose_sweep"]
        u = _clamp((z - zc) / max(0.05, z_front - zc), 0.0, 1.0)
        y_end = yn + (0.092 if lay["prof"]["is_911"] else 0.0)
        y = _lerp(yb, y_end, u ** 1.12)
        if body in ("supercar", "coupe") or lay["is_mid_engine"]:
            # Smooth C1 arch brow crest over front wheel (zf) tapering cleanly to z_front (zero cliff shelf)
            y_crest = max(lay["y_arch_top"], lay["rw"] + lay["ar"] + (0.044 if lay["prof"]["is_911"] else 0.032))
            if z <= lay["zf"]:
                w_cr = _smoothstep((z - zc) / max(0.05, lay["zf"] - zc))
            else:
                w_cr = 1.0 - _smoothstep((z - lay["zf"]) / max(0.08, z_front - lay["zf"]))
            y = _lerp(y, max(y, y_crest), w_cr)
    elif body in ("pickup", "cabover_truck") and z < lay["z_cab_back"]:
        y = lay["y_bed_top"]
    elif lay["is_mid_engine"] and z < lay["z_door_end"]:
        # Mid-engine supercar sculpted lowered rear haunch (hugging right over rear wheel arch!)
        u = _clamp((lay["z_door_end"] - z) / max(0.15, lay["z_door_end"] - lay["z_rear"]), 0.0, 1.0)
        y = _lerp(yb + 0.010, yb - 0.135, u ** 1.08)
    elif lay["is_round_bug"] and z < lay["zr"]:
        u = _clamp((lay["zr"] - z) / max(0.08, lay["zr"] - lay["z_rear"]), 0.0, 1.0)
        y = yb - 0.065 * (u ** 1.25)
    elif lay["prof"]["is_911"] and z < lay["zr"]:
        u = _clamp((lay["zr"] - z) / max(0.05, lay["zr"] - lay["z_rear"]), 0.0, 1.0)
        y = yb - 0.102 * _smoothstep(u)
    elif z < lay["zr"]:
        u = _clamp((lay["zr"] - z) / max(0.05, lay["zr"] - lay["z_rear"]), 0.0, 1.0)
        drop = 0.018 if (lay["is_boxy"] or body in ("van", "suv", "mpv")) else 0.048
        y = yb - drop * (u ** 1.35)
    else:
        if body in ("suv", "crossover", "coupe", "mpv", "sedan") and not lay["is_boxy"]:
            u = _clamp((lay["z_df1"] - z) / max(0.2, lay["z_df1"] - lay["zr"]), 0.0, 1.0)
            y = yb + 0.024 * u
        else:
            y = yb

    if lay["prof"]["is_911"]:
        dz_r = abs(z - lay["zr"])
        if dz_r < lay["ar"] * 1.38:
            y += 0.018 * _smoothstep(1.0 - dz_r / (lay["ar"] * 1.38))

    for wz in (lay["zf"], lay["zr"]):
        dz = abs(z - wz)
        span_a = lay["ar"] * 1.52
        if dz < span_a:
            u_a = dz / span_a
            min_clear = lay["rw"] + lay["ar"] * (max(0.0, 1.0 - u_a * u_a) ** 1.25) + 0.022
            y = _smax(y, min_clear, 0.014)
    return y


def _roof_x_at(lay, z):
    taper, _, _ = _taper_at(lay, z)
    base = lay["W"] * 0.5 * lay["roof_w_ratio"] * (0.93 + 0.07 * taper)
    if lay["is_round_bug"]:
        u = _clamp((lay["z_ws_top"] - z) / max(0.1, lay["z_ws_top"] - lay["z_roof_rear"]), 0.0, 1.0)
        base *= (0.90 + 0.10 * sin(u * pi))
    return base


def _fastback_c2_fn(lay):
    """Return cached C2 spline evaluator `(y, dy/dz)` spanning roof -> glass -> decklid -> integrated ducktail."""
    fn = lay.get("_fastback_c2")
    if fn is not None:
        return fn
    zwt = lay["z_ws_top"]
    zrr = lay["z_roof_rear"]
    z_cb = lay["z_cab_back"]
    z_rear = lay["z_rear"]
    yr = lay["y_roof"] - 0.024
    st = lay["st"]
    prof = lay["prof"]
    y_lip = _belt_y_at(lay, z_rear)

    if prof["is_911"]:
        y_cb_911 = max(y_lip + 0.032, _belt_y_at(lay, z_cb) - 0.006)
        z_m1 = _lerp(zrr, z_cb, 0.54)
        z_m2 = _lerp(z_cb, z_rear, 0.62)
        knots = [
            (zwt, yr),
            (_lerp(zwt, zrr, 0.52), yr + 0.020),
            (zrr, yr - 0.018),
            (z_m1, _lerp(yr - 0.018, y_cb_911, 0.54)),
            (z_cb, y_cb_911),
            (z_m2, _belt_y_at(lay, z_m2) + 0.006),
            (z_rear, y_lip + 0.028),
        ]
    elif lay["is_mid_engine"] and not lay["is_open_top"]:
        duck = 0.008 if lay["id"] == "car_lamborghini_huracan" else (0.018 if st.get("spoiler") else 0.010)
        z_m1 = _lerp(zrr, z_rear, 0.45)
        z_m2 = _lerp(zrr, z_rear, 0.80)
        knots = [
            (zwt, yr),
            (_lerp(zwt, zrr, 0.50), yr + 0.020),
            (zrr, yr - 0.014),
            (z_m1, _lerp(yr - 0.014, _belt_y_at(lay, z_m1) + 0.014, 0.72)),
            (z_m2, _belt_y_at(lay, z_m2) + 0.008),
            (z_rear, y_lip + duck),
        ]
    elif lay["is_liftback"] and not st.get("coupe_suv"):
        min_yr_rear = (lay["seat_y"] + 0.785) if lay["rear_z"] is not None else (yr - 0.070)
        y_rr = max(min_yr_rear, yr - (0.020 if lay["body"] == "coupe" else 0.048))
        duck = 0.020 if (st.get("spoiler") or lay["id"] in ("car_audi_a7", "car_merc_amg_gt")) else 0.012
        z_m1 = _lerp(zrr, z_rear, 0.52)
        z_m2 = _lerp(zrr, z_rear, 0.84)
        knots = [
            (zwt, yr),
            (_lerp(zwt, zrr, 0.50), yr + 0.020),
            (zrr, y_rr),
            (z_m1, _lerp(y_rr, y_lip + 0.016, 0.54)),
            (z_m2, _belt_y_at(lay, z_m2) + 0.010),
            (z_rear, y_lip + duck),
        ]
    else:
        min_yr_rear = (lay["seat_y"] + 0.785) if lay["rear_z"] is not None else (yr - 0.068)
        y_rr = max(min_yr_rear, yr - (0.022 if (lay["body"] == "coupe" and lay["seats"] <= 2) else 0.044))
        duck = 0.028 if (st.get("spoiler") and lay["id"] in ("car_ford_mustang", "car_chevy_camaro", "car_hyundai_ioniq6")) else (0.020 if st.get("fastback") else 0.012)
        y_cb_fb = max(y_lip + 0.026, _belt_y_at(lay, z_cb) + 0.004)
        z_m2 = _lerp(z_cb, z_rear, 0.62)
        knots = [
            (zwt, yr),
            (_lerp(zwt, zrr, 0.50), yr + 0.020),
            (zrr, y_rr),
            (_lerp(zrr, z_cb, 0.52), _lerp(y_rr, y_cb_fb, 0.54)),
            (z_cb, y_cb_fb),
            (z_m2, _belt_y_at(lay, z_m2) + 0.010),
            (z_rear, y_lip + duck),
        ]
    fn = _pchip_cubic_spline(knots)
    lay["_fastback_c2"] = fn
    return fn


def _roof_y_at(lay, z):
    zc = lay["z_cowl"]
    zwt = lay["z_ws_top"]
    zrr = lay["z_roof_rear"]
    yr = lay["y_roof"] - 0.024
    st = lay["st"]
    prof = lay["prof"]

    if z >= zwt:
        u = _clamp((z - zwt) / max(0.05, zc - zwt), 0.0, 1.0)
        return _lerp(yr, _belt_y_at(lay, zc), u)

    use_c2 = bool(
        prof["is_911"]
        or (lay["is_mid_engine"] and not lay["is_open_top"])
        or (lay["is_fastback"] and not lay["is_open_top"])
        or (lay["is_liftback"] and not st.get("coupe_suv"))
    )
    if use_c2:
        return _fastback_c2_fn(lay)(z)[0]

    is_slope = bool(st.get("coupe_suv") or st.get("fastback") or lay["body"] == "coupe")
    if is_slope:
        raw_drop = 0.088 if st.get("coupe_suv") else 0.068
        if lay["rear_z"] is not None:
            min_yr_rear = lay["seat_y"] + 0.78
            drop_r = _clamp(yr - min_yr_rear, 0.026, raw_drop)
        else:
            drop_r = raw_drop
    else:
        drop_r = 0.048 if prof["is_round_bug"] else 0.022

    if z <= zrr:
        return yr - drop_r
    u = (zwt - z) / max(0.05, zwt - zrr)
    if prof["is_round_bug"]:
        return yr + 0.042 * sin(u * pi) - drop_r * (u ** 1.8)
    arch = 0.024 * sin(u * pi)
    if is_slope:
        arch -= drop_r * (u ** 1.65)
    elif st.get("high_roof"):
        arch += 0.032 * sin(u * pi) - drop_r * (u ** 2.2)
    else:
        arch -= drop_r * (u ** 2.2)
    return yr + arch


def _side_section_x(lay, z):
    """Return 5-station sculpted cross-section half-widths: (x_sill, x_rocker, x_crease, x_shoulder, x_belt)."""
    hw = lay["W"] * 0.5
    taper, flare, waist = _taper_at(lay, z)
    prof = lay["prof"]
    sx = hw * taper
    if lay["is_boxy"]:
        # Upright SUV / van / G-Class / UAZ with subtle rocker tuck, waist pull & arch haunches
        sx_b = sx * 0.962 if prof["is_g_wagon"] else sx
        x_sill = min(hw - 0.008, sx_b * 0.928 - waist * 0.45)
        x_rocker = min(hw - 0.002, sx_b * 0.972 + flare * 0.65 - waist * 0.85)
        x_crease = min(hw - 0.001, sx_b * 0.980 + flare * 0.78 - waist)
        x_shoulder = min(hw - 0.002, sx_b * 0.972 + flare * 0.55 - waist * 0.65)
        x_belt = min(hw - 0.006, sx_b * 0.935 + flare * 0.20 - waist * 0.40)
        return x_sill, x_rocker, x_crease, x_shoulder, x_belt

    # Sculpted automotive tumblehome, lower rocker undercut, coke-bottle waist, shoulder crease & arch haunch
    sc = prof["shoulder_crease"]
    rt = prof["rocker_tuck"]
    flank_base = 0.978 if lay["W"] < 1.65 else 0.970
    x_sill = min(hw - 0.008, sx * (flank_base - rt) - waist * 0.50)
    x_rocker = min(hw - 0.002, sx * (flank_base - 0.024) + flare * 0.88 - waist * 0.95)
    x_crease = min(hw - 0.001, sx * flank_base + flare * 0.95 - waist)
    x_shoulder = min(hw - 0.002, sx * (flank_base - 0.016 - sc * 0.30) + flare * 0.62 - waist * 0.72)
    x_belt = min(hw - 0.006, sx * (flank_base - 0.072 - sc * 0.40) + flare * 0.28 - waist * 0.42)
    return x_sill, x_rocker, x_crease, x_shoulder, x_belt


def _nose_z_at_x(lay, x):
    """Curved front nose outer surface profile z(x)."""
    hw = max(0.2, _side_section_x(lay, lay["L"] * 0.5 - lay["nose_sweep"])[2])
    u = _clamp(abs(x) / hw, 0.0, 1.0)
    return lay["L"] * 0.50 - (u * u) * lay["nose_sweep"]


def _tail_z_at_x(lay, x):
    """Curved rear fascia outer surface profile z(x) respecting spare-tail inset."""
    z_base = -lay["L"] * 0.50 + lay["rear_inset"]
    hw = max(0.2, _side_section_x(lay, z_base + lay["tail_sweep"])[2])
    u = _clamp(abs(x) / hw, 0.0, 1.0)
    return z_base + (u * u) * lay["tail_sweep"]


def _nose_yaw_at_x(lay, x):
    hw = max(0.2, _side_section_x(lay, lay["L"] * 0.45)[2])
    dzdx = -2.0 * x * lay["nose_sweep"] / (hw * hw)
    return atan2(-dzdx, 1.0)


def _tail_yaw_at_x(lay, x):
    hw = max(0.2, _side_section_x(lay, -lay["L"] * 0.45)[2])
    dzdx = 2.0 * x * lay["tail_sweep"] / (hw * hw)
    return atan2(dzdx, 1.0)


def _rear_aperture(lay):
    """Compute unified rear opening width/heights/hinge-belt shared by body shell & rear trunk/hatch/barn doors."""
    z_rear = lay["z_rear"]
    zrr = lay["z_roof_rear"]
    y_belt_r = _belt_y_at(lay, z_rear)
    min_bumper_top = lay["h0"] + (0.342 if lay["st"].get("chrome_bumper") else 0.324)
    y_sill_rear = min(y_belt_r - 0.13, max(lay["y_bed_floor"] + 0.045, min_bumper_top))
    xd_q = _side_section_x(lay, z_rear)[4] - 0.016
    xr_r = _roof_x_at(lay, zrr)

    if lay["is_boxy"] and lay["trunk"] in ("barn", "hatch", "side_swing"):
        p_w = _clamp(lay["W"] * 0.048, 0.072, 0.102)
    else:
        p_w = _clamp(lay["W"] * 0.056, 0.082, 0.115)

    x_ap_belt = max(0.42, xd_q - p_w)
    x_ap_roof = max(0.38, min(x_ap_belt - 0.015, xr_r - p_w * 0.88))
    if lay["is_liftback"]:
        z_hatch_belt = lay["z_cab_back"]
    else:
        z_hatch_belt = _lerp(z_rear, zrr, 0.12)
    return {
        "z_rear": z_rear,
        "y_belt_r": y_belt_r,
        "y_sill_rear": y_sill_rear,
        "xd_q": xd_q,
        "xr_r": xr_r,
        "p_w": p_w,
        "x_ap_belt": x_ap_belt,
        "x_ap_roof": x_ap_roof,
        "z_hatch_belt": z_hatch_belt,
    }


def _flank_full_profile(lay, z, tuck=0.0):
    """Return full-height 10-station flank curve [(x, y), ...] from y_door0 to y_belt(z) plus radial wheel-arch haunch."""
    hw = lay["W"] * 0.5
    x0, x1, x2, x3, x4 = _side_section_x(lay, z)
    x0, x1, x2, x3, x4 = x0 - tuck, x1 - tuck, x2 - tuck, x3 - tuck, x4 - tuck
    prof = lay["prof"]
    is_boxy = lay["is_boxy"]

    y_bot = lay["y_door0"]
    y_top = max(y_bot + 0.08, _belt_y_at(lay, z))
    span = y_top - y_bot
    u_fwd = _clamp((lay["z_df1"] - z) / max(0.25, lay["z_df1"] - lay["z_door_end"]), 0.0, 1.0)
    kick = 0.042 * u_fwd if (prof["is_vf3"] or lay["id"] in ("car_mazda_3", "car_mitsu_xpander", "car_hyundai_i10")) else 0.014 * u_fwd
    y_lo_base = y_bot + 0.085 + kick
    y_hi_base = y_top - _clamp(span * 0.14, 0.052, 0.088)

    y_rk = min(y_top - span * 0.65, max(y_bot + span * 0.12, y_bot + 0.044))
    y_uc = _lerp(y_bot, y_rk, 0.46)
    y_lc = _clamp(y_lo_base, y_rk + 0.018, y_top - span * 0.44)
    y_hc_dn = _clamp(y_hi_base - 0.024, y_lc + 0.028, y_top - 0.042)
    y_hc = _clamp(y_hi_base, y_hc_dn + 0.018, y_top - 0.024)
    y_mid_lo = _lerp(y_lc, y_hc_dn, 0.36)
    y_mid_hi = _lerp(y_lc, y_hc_dn, 0.68)
    y_sh_ch = _lerp(y_hc, y_top, 0.56)

    if is_boxy:
        c_in = 0.0040
        c_pk = 0.0035
        swell = 0.0025
    else:
        c_in = 0.0075 if prof["shoulder_crease"] >= 0.025 else 0.0058
        c_pk = min(0.0050, prof["shoulder_crease"] * 0.18)
        swell = 0.0060 if prof["shoulder_crease"] >= 0.025 else 0.0045

    x_rk = min(hw - 0.001, x1)
    x_uc = min(hw - 0.001, _lerp(x0, x_rk, 0.58))
    x_lc = min(hw - 0.001, x2 - c_in)
    x_mid_lo = min(hw - 0.001, x2 + swell * 0.65)
    x_mid_hi = min(hw - 0.001, _lerp(x2, x3, 0.42) + swell)
    x_hc = min(hw - 0.001, x3 + c_pk)
    x_hc_dn = min(hw - 0.001, _lerp(x_mid_hi, x_hc, 0.72))
    x_sh_ch = min(hw - 0.001, _lerp(x_hc, x4, 0.50))
    return [
        (x0, y_bot),
        (x_uc, y_uc),
        (x_rk, y_rk),
        (x_lc, y_lc),
        (x_mid_lo, y_mid_lo),
        (x_mid_hi, y_mid_hi),
        (x_hc_dn, y_hc_dn),
        (x_hc, y_hc),
        (x_sh_ch, y_sh_ch),
        (x4, y_top),
    ]


def _flank_x_at_y(lay, z, y, full_pts=None, tuck=0.0):
    """Evaluate continuous smooth flank X at true world height y (including radial wheel-arch haunch)."""
    if full_pts is None:
        full_pts = _flank_full_profile(lay, z, tuck=tuck)
    hw = lay["W"] * 0.5 - tuck
    if y <= full_pts[0][1]:
        bx = full_pts[0][0]
    elif y >= full_pts[-1][1]:
        bx = full_pts[-1][0]
    else:
        bx = full_pts[-1][0]
        for i in range(len(full_pts) - 1):
            xa, ya = full_pts[i]
            xb, yb = full_pts[i + 1]
            if y <= yb:
                t = _clamp((y - ya) / max(1e-5, yb - ya), 0.0, 1.0)
                bx = _lerp(xa, xb, t)
                break

    # Add smooth concentric radial wheel-arch shoulder swell around front & rear wheel arches
    ar = lay["ar"]
    rw = lay["rw"]
    rad_amp = 0.0035 if lay["is_boxy"] else (0.0110 if lay["body"] in ("supercar", "coupe") or lay["prof"]["is_sport_trim"] else 0.0075)
    for wz in (lay["zf"], lay["zr"]):
        dy = max(0.0, y - rw)
        dr = sqrt((z - wz) ** 2 + dy * dy)
        if ar * 0.85 <= dr <= ar * 1.48:
            u_r = _clamp((dr - ar * 0.96) / (ar * 0.52), 0.0, 1.0)
            y_wt = _smoothstep(_clamp((y - lay["y_door0"]) / 0.14, 0.0, 1.0))
            bx = min(hw - 0.001, bx + rad_amp * y_wt * (_smoothstep(1.0 - u_r) ** 1.15))
    return bx


def _side_profile_pts(lay, z, y0, y1, tuck=0.0):
    """Return 10-station sculpted side silhouette [(x, y), ...] evaluated at true world height y (zero wheel-arch pinch!)."""
    full_pts = _flank_full_profile(lay, z, tuck=tuck)
    y_bot, y_top = full_pts[0][1], full_pts[-1][1]
    if y1 <= y_bot + 0.015:
        # Pure lower rocker sill strip below y_door0
        x_sill = full_pts[0][0]
        x_rk = full_pts[2][0]
        out = []
        for k in range(10):
            tk = k / 9.0
            yk = _lerp(y0, y1, tk)
            xk = _lerp(x_sill, _lerp(x_sill, x_rk, 0.65), _smoothstep(tk))
            out.append((xk, yk))
        return out

    t_arch = _smoothstep(_clamp((y0 - y_bot) / 0.14, 0.0, 1.0))
    span_full = max(0.05, y_top - y_bot)
    pts = []
    for k in range(10):
        t_full = (full_pts[k][1] - y_bot) / span_full
        t_k = _lerp(t_full, k / 9.0, t_arch)
        yk = _lerp(y0, y1, t_k)
        if k > 0 and yk <= pts[-1][1] + 0.002:
            yk = min(y1, pts[-1][1] + 0.002)
        xk = _flank_x_at_y(lay, z, yk, full_pts=full_pts, tuck=tuck)
        pts.append((xk, yk))
    pts[0] = (_flank_x_at_y(lay, z, y0, full_pts=full_pts, tuck=tuck), y0)
    pts[-1] = (_flank_x_at_y(lay, z, y1, full_pts=full_pts, tuck=tuck), y1)
    return pts


def _surface_x_at(lay, z, y):
    """Interpolate exact outer body/door panel half-width at longitudinal coordinate z and height y."""
    return _flank_x_at_y(lay, z, y)


def _make_side_panel(lay, sx, z_pts, y_lo_fn, y_hi_fn, thick=0.040, inset_ends=0.0, front_z_warp=None, pocket=None, side_scoop=None, out_off=0.0):
    """Build watertight sculpted side body/door/quarter panel with optional handle pocket or deep recessed side air-intake scoop."""
    secs = []
    nz = len(z_pts)
    for iz, z in enumerate(z_pts):
        y0 = y_lo_fn(z)
        y1 = max(y0 + 0.045, y_hi_fn(z))
        tuck = inset_ends if (iz == 0 or iz == nz - 1) and nz >= 3 else 0.0
        prof_pts = _side_profile_pts(lay, z, y0, y1, tuck=tuck)
        if out_off != 0.0 and prof_pts:
            hw_max = lay["W"] * 0.5 - 0.002
            prof_pts = [(min(hw_max, max(0.06, px + out_off)), py) for px, py in prof_pts]
        if prof_pts and pocket is not None:
            p_zh, p_yh, p_zw, p_y_lo, p_y_hi, p_depth = pocket
            extra_ys = (p_yh - p_y_lo, p_yh - p_y_lo * 0.55, p_yh, p_yh + p_y_hi * 0.55, p_yh + p_y_hi)
            dz = abs(z - p_zh)
            tz = _smoothstep(1.0 - _clamp((dz - p_zw * 0.60) / max(0.008, p_zw * 0.40), 0.0, 1.0)) if dz < p_zw else 0.0
            merged = list(prof_pts)
            base_ys = [pt[1] for pt in prof_pts]
            for ey in extra_ys:
                ey_c = _clamp(ey, y0 + 0.006, y1 - 0.006)
                for by in base_ys:
                    if abs(ey_c - by) < 0.0018:
                        ey_c = _clamp(ey_c + (0.0022 if ey_c >= by else -0.0022), y0 + 0.004, y1 - 0.004)
                base_ys.append(ey_c)
                bx = merged[-1][0]
                for ii in range(len(prof_pts) - 1):
                    xa, ya = prof_pts[ii]
                    xb, yb = prof_pts[ii + 1]
                    if ey_c <= yb:
                        bx = _lerp(xa, xb, (ey_c - ya) / max(1e-5, yb - ya))
                        break
                if tz > 0.0:
                    if ey_c < p_yh:
                        ty_v = _clamp((ey_c - (p_yh - p_y_lo)) / max(0.006, p_y_lo * 0.45), 0.0, 1.0)
                    else:
                        ty_v = _clamp(((p_yh + p_y_hi) - ey_c) / max(0.006, p_y_hi * 0.45), 0.0, 1.0)
                    bx = max(0.06, bx - p_depth * tz * _smoothstep(ty_v))
                merged.append((bx, ey_c))
            prof_pts = sorted(merged, key=lambda pt: pt[1])
        elif prof_pts and side_scoop is not None:
            # Deep carved mid-engine supercar side air-intake pocket + integrated proud rear C-scoop cowl lip
            s_zf, s_zr, s_y0, s_y1, s_depth = side_scoop
            if s_zr <= z <= s_zf:
                tz = _smoothstep(_clamp((s_zf - z) / max(0.05, s_zf - s_zr), 0.0, 1.0)) ** 0.85
                if z <= s_zr + 0.028:
                    tz *= _smoothstep(_clamp((z - s_zr) / 0.028, 0.0, 1.0))
                lip_swell = 0.0
            elif s_zr - 0.060 <= z < s_zr:
                tz = 0.0
                lip_swell = 0.011 * sin(_clamp((s_zr - z) / 0.060, 0.0, 1.0) * pi)
            else:
                tz = 0.0
                lip_swell = 0.0
            out_pts = []
            for px, py in prof_pts:
                if (tz > 0.0 or lip_swell > 0.0) and s_y0 <= py <= s_y1:
                    ty_lo = _smoothstep(_clamp((py - s_y0) / 0.065, 0.0, 1.0))
                    ty_hi = _smoothstep(_clamp((s_y1 - py) / 0.065, 0.0, 1.0))
                    env_y = min(ty_lo, ty_hi)
                    px = max(0.10, px - s_depth * tz * env_y + lip_swell * env_y)
                out_pts.append((px, py))
            prof_pts = out_pts
        ti = max(0.022, thick)
        mid_x, mid_y = prof_pts[len(prof_pts) // 2]
        x_bot, _ = prof_pts[0]
        x_top, _ = prof_pts[-1]
        pts = [(sx * max(0.05, x_bot - ti), y0, z)]
        pts.extend((sx * px, py, z) for px, py in prof_pts)
        pts.append((sx * max(0.05, x_top - ti), y1, z))
        pts.append((sx * max(0.05, mid_x - ti * 1.15), mid_y, z))
        if front_z_warp is not None:
            pts = [(px, py, front_z_warp(abs(px), py, z)) for px, py, _ in pts]
        secs.append(pts)
    return loft(secs, caps=True)


def _z_samples(z_hi, z_lo, lay, extra_zs=None):
    pts = [z_hi, z_lo]
    ar = lay["ar"]
    for wz in (lay["zf"], lay["zr"]):
        for off in (-1.36, -1.14, -1.01, -0.92, -0.78, -0.58, -0.32, 0.0, 0.32, 0.58, 0.78, 0.92, 1.01, 1.14, 1.36):
            zz = wz + off * ar
            if z_lo + 0.014 < zz < z_hi - 0.014:
                pts.append(zz)
    z_fa = lay["zf"] + ar * 1.02
    if z_hi - z_fa > 0.14 and z_fa > z_lo:
        for t_f in (0.35, 0.68):
            zz = _lerp(z_fa, z_hi, t_f)
            if z_lo + 0.014 < zz < z_hi - 0.014:
                pts.append(zz)
    # Subdivide any wide span (e.g., across front/rear doors) so coke-bottle waist & haunches curve smoothly
    pts_s = sorted(set(pts), reverse=True)
    dense = [pts_s[0]]
    for z_next in pts_s[1:]:
        gap_z = dense[-1] - z_next
        if gap_z > 0.17:
            n_sub = max(2, int(math.ceil(gap_z / 0.15)))
            for k in range(1, n_sub):
                dense.append(_lerp(dense[-1], z_next, k / n_sub))
        dense.append(z_next)
    if extra_zs:
        for ez in extra_zs:
            if z_lo + 0.004 < ez < z_hi - 0.004:
                dense.append(ez)
    pts = sorted(set(dense), reverse=True)
    out = [pts[0]]
    min_step = 0.006 if extra_zs else 0.014
    for z in pts[1:]:
        if out[-1] - z >= min_step:
            out.append(z)
    if out[-1] > z_lo + 0.006:
        out.append(z_lo)
    elif len(out) >= 2:
        out[-1] = z_lo
    if len(out) == 1:
        out.append(z_lo)
    return out


# ---------------------------------------------------------------------------
# Hollow Revolve / Bezel / Convex Lens Helpers & Brand-Authentic Grilles
# ---------------------------------------------------------------------------

def _revolve_ring_y(prof, seg=16):
    """Build closed hollow annular ring by revolving closed section `prof = [(r, y), ...]` around Y."""
    V, F = [], []
    m = len(prof)
    for k in range(seg):
        a = 2.0 * pi * k / seg
        sa, ca = sin(a), cos(a)
        for r, y in prof:
            V.append((r * sa, y, r * ca))
    for k in range(seg):
        k2 = (k + 1) % seg
        for j in range(m):
            j2 = (j + 1) % m
            F.append((k * m + j, k2 * m + j, k2 * m + j2, k * m + j2))
    return V, F


def _convex_lens_dome(r, h, y0, seg=16, rings=3):
    """Build watertight convex optical projector lens dome peaking at `y0 + h`."""
    V, F, rings_v = [], [], []
    for k in range(rings):
        ang = (pi * 0.5) * k / rings
        rk = r * cos(ang)
        yk = y0 + h * sin(ang)
        ring = []
        for i in range(seg):
            a = 2.0 * pi * i / seg
            ring.append(len(V))
            V.append((rk * sin(a), yk, rk * cos(a)))
        rings_v.append(ring)
    pole = len(V)
    V.append((0.0, y0 + h, 0.0))
    for A, B in zip(rings_v, rings_v[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            F.append((A[i], A[j], B[j], B[i]))
    top = rings_v[-1]
    for i in range(seg):
        j = (i + 1) % seg
        F.append((top[i], top[j], pole))
    F.append(tuple(reversed(rings_v[0])))
    return V, F


def _bezel_poly_ring(poly_xy, z_out_b, z_out_f, z_in_f, z_in_b, scale_in_x=0.86, scale_in_y=None, scale_out_b=1.02):
    """Build closed hollow chamfered bezel ring around a CCW 2D polygon `poly_xy` (zero center cap)."""
    if scale_in_y is None:
        scale_in_y = scale_in_x
    V, F = [], []
    n = len(poly_xy)
    for px, py in poly_xy:
        V.extend([
            (px * scale_out_b, py * scale_out_b, z_out_b),
            (px, py, z_out_f),
            (px * scale_in_x, py * scale_in_y, z_in_f),
            (px * (scale_in_x - 0.02), py * (scale_in_y - 0.02), z_in_b),
        ])
    for k in range(n):
        k2 = (k + 1) % n
        for j in range(4):
            j2 = (j + 1) % 4
            F.append((k * 4 + j, k2 * 4 + j, k2 * 4 + j2, k * 4 + j2))
    return V, F


def _nose_surface_z(lay, y, x=0.0):
    """Return the exact front skin Z of `nose_grid` at `(x, y)` for flush nose-mounted emblems."""
    h0 = lay["h0"]
    y_no = lay["y_nose"]
    gr_y = _lerp(h0 + 0.16, y_no - 0.04, 0.58)
    gr_h = _clamp((y_no - h0) * 0.48, 0.16, 0.29)
    y_air_top = _clamp(gr_y - gr_h * 0.48, h0 + 0.125, h0 + 0.195)
    nose_top_z = -0.052 if (not lay["is_boxy"] and not lay["is_cabover"]) else -0.022
    nose_mid_z = -0.020 if (not lay["is_boxy"] and not lay["is_cabover"]) else -0.012
    lvl = _clamp((y - y_air_top) / max(0.05, y_no - y_air_top), 0.0, 1.0)
    z_off = _lerp(0.004, nose_mid_z, lvl / 0.55) if lvl <= 0.55 else _lerp(nose_mid_z, nose_top_z, (lvl - 0.55) / 0.45)
    return _nose_z_at_x(lay, x) + z_off + 0.015


def _oval_plinth_loft(rx, ry, z0, z1, seg=16, bevel_r=0.90):
    """Build a chamfered closed elliptical/pill plinth facing +Z between `z0` and `z1`."""
    zm = _lerp(z0, z1, 0.72)
    r0 = [(rx * cos(2 * pi * k / seg), ry * sin(2 * pi * k / seg), z0) for k in range(seg)]
    r1 = [(rx * cos(2 * pi * k / seg), ry * sin(2 * pi * k / seg), zm) for k in range(seg)]
    r2 = [(rx * bevel_r * cos(2 * pi * k / seg), ry * bevel_r * sin(2 * pi * k / seg), z1) for k in range(seg)]
    return loft([r0, r1, r2], caps=True)


def _add_brand_emblem(host, brand, x, y, z, yaw=0.0, pitch=0.0, scale=1.0, rear=False):
    """Build a high-contrast 3-layer brand emblem: beveled chrome bezel + dark `#0b0e14` plinth + sculpted chrome icon."""
    s = float(scale)
    ry = yaw + (pi if rear else 0.0)
    rx = -pitch if rear else pitch
    m = M(x, y, z, rx, ry, 0.0)
    plinth_mat = "#0b0e14"

    if brand == "VinFast":
        # Chamfered shield bezel + deep dark plinth + sculpted twin-arm chrome V-chevron
        host.add(hs_bevel(box(0.062 * s, 0.066 * s, 0.008), 0.0022, 2), "chrome", m)
        host.add(hs_bevel(box(0.050 * s, 0.054 * s, 0.007), 0.0016, 1), plinth_mat, m @ M(0, 0, 0.0035))
        for sx in (1, -1):
            host.add(box(0.0085 * s, 0.036 * s, 0.006), "chrome", m @ M(sx * 0.0095 * s, 0.001 * s, 0.0068, 0, 0, sx * -0.44), flat=True)
        host.add(box(0.011 * s, 0.010 * s, 0.006), "chrome", m @ M(0, -0.013 * s, 0.0068), flat=True)
    elif brand == "Honda":
        # Rounded-rect chrome bezel + dark plinth + flared H-pillars & arched crossbar
        host.add(hs_bevel(box(0.072 * s, 0.060 * s, 0.008), 0.0025, 2), "chrome", m)
        host.add(hs_bevel(box(0.058 * s, 0.046 * s, 0.007), 0.0018, 1), plinth_mat, m @ M(0, 0, 0.0035))
        for sx in (1, -1):
            host.add(box(0.008 * s, 0.034 * s, 0.006), "chrome", m @ M(sx * 0.0155 * s, 0.0, 0.0068, 0, 0, sx * -0.08), flat=True)
        host.add(box(0.034 * s, 0.0075 * s, 0.006), "chrome", m @ M(0, -0.001 * s, 0.0068), flat=True)
    elif brand == "Hyundai":
        # Horizontal oval chrome bezel + dark oval plinth + tilted Hyundai H motif
        host.add(_oval_plinth_loft(0.044 * s, 0.025 * s, -0.004, 0.004, 16, 0.91), "chrome", m)
        host.add(_oval_plinth_loft(0.038 * s, 0.0195 * s, 0.000, 0.0065, 16, 0.94), plinth_mat, m)
        for sx in (1, -1):
            host.add(box(0.007 * s, 0.024 * s, 0.0055), "chrome", m @ M(sx * 0.013 * s, 0.0, 0.0065, 0, 0, -0.22), flat=True)
        host.add(box(0.028 * s, 0.0065 * s, 0.0055), "chrome", m @ M(0, 0.0, 0.0065, 0, 0, 0.24), flat=True)
    elif brand == "Kia":
        # Sleek horizontal pill chrome bezel + dark plinth + modern KN/Kia bar emblem
        host.add(hs_bevel(box(0.096 * s, 0.036 * s, 0.008), 0.0025, 2), "chrome", m)
        host.add(hs_bevel(box(0.082 * s, 0.024 * s, 0.007), 0.0018, 1), plinth_mat, m @ M(0, 0, 0.0035))
        host.add(box(0.0065 * s, 0.015 * s, 0.0055), "chrome", m @ M(-0.025 * s, 0.0, 0.0065), flat=True)
        host.add(box(0.028 * s, 0.006 * s, 0.0055), "chrome", m @ M(-0.008 * s, 0.0, 0.0065, 0, 0, 0.42), flat=True)
        host.add(box(0.028 * s, 0.006 * s, 0.0055), "chrome", m @ M(0.014 * s, 0.0, 0.0065, 0, 0, -0.42), flat=True)
        host.add(box(0.0065 * s, 0.015 * s, 0.0055), "chrome", m @ M(0.028 * s, 0.0, 0.0065), flat=True)
    elif brand == "Toyota":
        host.add(_oval_plinth_loft(0.040 * s, 0.026 * s, -0.004, 0.004, 16, 0.91), "chrome", m)
        host.add(_oval_plinth_loft(0.034 * s, 0.0205 * s, 0.000, 0.0065, 16, 0.94), plinth_mat, m)
        host.add(box(0.048 * s, 0.0065 * s, 0.0055), "chrome", m @ M(0, 0.005 * s, 0.0065), flat=True)
        host.add(box(0.0075 * s, 0.026 * s, 0.0055), "chrome", m @ M(0, 0.0, 0.0065), flat=True)
    elif brand == "Mazda":
        host.add(_oval_plinth_loft(0.036 * s, 0.027 * s, -0.004, 0.004, 16, 0.91), "chrome", m)
        host.add(_oval_plinth_loft(0.030 * s, 0.0215 * s, 0.000, 0.0065, 16, 0.94), plinth_mat, m)
        for sx in (1, -1):
            host.add(box(0.006 * s, 0.022 * s, 0.0055), "chrome", m @ M(sx * 0.010 * s, 0.002 * s, 0.0065, 0, 0, sx * -0.45), flat=True)
    elif "BMW" in brand:
        host.add(_oval_plinth_loft(0.028 * s, 0.028 * s, -0.004, 0.004, 16, 0.90), "chrome", m)
        host.add(_oval_plinth_loft(0.023 * s, 0.023 * s, 0.000, 0.0065, 16, 0.94), plinth_mat, m)
        for q_ang, q_col in ((0.0, "sign_blue"), (pi, "sign_blue"), (pi * 0.5, "sign_white"), (pi * 1.5, "sign_white")):
            host.add(box(0.011 * s, 0.011 * s, 0.005), q_col, m @ M(cos(q_ang + 0.78) * 0.009 * s, sin(q_ang + 0.78) * 0.009 * s, 0.0065), flat=True)
    elif brand == "Mercedes-Benz":
        host.add(_oval_plinth_loft(0.029 * s, 0.029 * s, -0.004, 0.004, 16, 0.90), "chrome", m)
        host.add(_oval_plinth_loft(0.024 * s, 0.024 * s, 0.000, 0.0065, 16, 0.94), plinth_mat, m)
        for ang in (0.0, 2.094, 4.188):
            host.add(box(0.0055 * s, 0.021 * s, 0.005), "chrome", m @ M(sin(ang) * 0.010 * s, cos(ang) * 0.010 * s, 0.0065, 0, 0, -ang), flat=True)
    else:
        # Generic modern oval emblem plinth (Ford, VW, Peugeot, Mitsubishi, Nissan, Audi, etc.)
        host.add(_oval_plinth_loft(0.036 * s, 0.022 * s, -0.004, 0.004, 16, 0.91), "chrome", m)
        host.add(_oval_plinth_loft(0.030 * s, 0.017 * s, 0.000, 0.0065, 16, 0.94), plinth_mat, m)
        host.add(box(0.034 * s, 0.007 * s, 0.0055), "chrome", m @ M(0, 0, 0.0065), flat=True)


def _build_grille(b, lay, y_ctr, w_max, h_max):
    """Build brand-authentic front grille conforming to curved nose `z_nose(x)`."""
    gr = lay["st"].get("grille", "wide_slat")
    lm = lay["st"].get("lamps", "sharp")
    gw = w_max
    gh = h_max
    zf_0 = _nose_z_at_x(lay, 0.0)
    zf_c = zf_0 + 0.014

    def _curved_strip(w, h, y=y_ctr, z_rel=0.0, mat="plastic_black", thick=0.030):
        hw = max(0.03, w * 0.5)
        xs = [hw * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
        b.add(solid_loft([
            [(x, y - h * 0.5, _nose_z_at_x(lay, x) + 0.014 + z_rel) for x in xs],
            [(x, y + h * 0.5, _nose_z_at_x(lay, x) + 0.014 + z_rel) for x in xs],
        ], thick=thick), mat)

    def _curved_trap(w_bot, w_top, h, y=y_ctr, z_rel=0.0, mat="plastic_black", thick=0.030):
        hb = max(0.03, w_bot * 0.5)
        ht = max(0.03, w_top * 0.5)
        xs_b = [hb * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
        xs_t = [ht * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
        b.add(solid_loft([
            [(x, y - h * 0.5, _nose_z_at_x(lay, x) + 0.014 + z_rel) for x in xs_b],
            [(x, y + h * 0.5, _nose_z_at_x(lay, x) + 0.014 + z_rel) for x in xs_t],
        ], thick=thick), mat)

    def _curved_hex(w_mid, w_cap, h, y=y_ctr, z_rel=0.0, mat="plastic_black", thick=0.030):
        hm, hc = max(0.04, w_mid * 0.5), max(0.03, w_cap * 0.5)
        xs_c = [hc * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
        xs_m = [hm * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
        b.add(solid_loft([
            [(x, y - h * 0.5, _nose_z_at_x(lay, x) + 0.014 + z_rel) for x in xs_c],
            [(x, y, _nose_z_at_x(lay, x) + 0.014 + z_rel) for x in xs_m],
            [(x, y + h * 0.5, _nose_z_at_x(lay, x) + 0.014 + z_rel) for x in xs_c],
        ], thick=thick), mat)

    def _backing(w, h, y=y_ctr, z=zf_c - 0.008, mat="plastic_black"):
        _curved_strip(w, h, y=y, z_rel=(z - zf_c), mat=mat, thick=0.030)

    def _hbar(w, h, y=y_ctr, z_rel=0.0, mat="chrome", thick=0.014):
        _curved_strip(w, h, y=y, z_rel=z_rel, mat=mat, thick=thick)

    if gr == "vf_v":
        # EV VinFast: NO black radiator grille box on smooth EV nose! Only single crisp chrome+LED V-wing!
        if lay["prof"]["is_vf3"]:
            # VF3: full-width black headlamp/grille mask bar + single crisp silver V-wing + contrasted V plinth
            _curved_strip(gw * 1.58, gh * 0.68, y=y_ctr + gh * 0.20, z_rel=-0.010, mat="plastic_black", thick=0.024)
            for sx in (1, -1):
                x_tip = sx * gw * 0.44
                b.add(sweep([(0.0, y_ctr + gh * 0.04, zf_c + 0.008), (x_tip, y_ctr + gh * 0.34, _nose_z_at_x(lay, x_tip) + 0.004)], 0.011, 6), "chrome")
            _add_brand_emblem(b, "VinFast", 0.0, y_ctr + gh * 0.14, zf_c + 0.012, scale=0.88)
        else:
            if not lay["is_ev"]:
                # ICE VinFast (Fadil, Lux A2.0, Lux SA2.0, President) keep a dark slatted intake behind V-wing
                _curved_hex(gw * 0.78, gw * 0.62, gh * 0.72, y=y_ctr - gh * 0.04, z_rel=-0.008, mat="plastic_black")
            y_v_ctr = y_ctr + (gh * 0.12 if lay["is_ev"] else gh * 0.06)
            for sx in (1, -1):
                x_mid = sx * gw * 0.26
                x_tip = sx * gw * 0.62
                b.add(sweep([
                    (0.0, y_v_ctr - gh * 0.22, zf_c + 0.010),
                    (x_mid, y_v_ctr + gh * 0.04, _nose_z_at_x(lay, x_mid) + 0.008),
                    (x_tip, y_v_ctr + gh * 0.16, _nose_z_at_x(lay, x_tip) + 0.004),
                ], 0.011, 6), "chrome")
                if lay["is_ev"] and lm == "vf_wing":
                    b.add(sweep([
                        (sx * 0.032, y_v_ctr - gh * 0.11, zf_c + 0.019),
                        (x_mid, y_v_ctr + gh * 0.10, _nose_z_at_x(lay, x_mid) + 0.017),
                        (x_tip * 0.98, y_v_ctr + gh * 0.22, _nose_z_at_x(lay, x_tip * 0.98) + 0.012),
                    ], 0.009, 5), "led_drl")
            _add_brand_emblem(b, "VinFast", 0.0, y_v_ctr - gh * 0.13, zf_c + 0.016, scale=1.02)

    elif gr in ("bmw_kidney", "bmw_tall_kidney"):
        tall = (gr == "bmw_tall_kidney")
        is_bmw_hero = bool(lay["prof"]["is_m3"] or lay["prof"]["is_x6"])
        kw = gw * (0.37 if tall else 0.39)
        kh = gh * (1.28 if tall else 0.82)
        ky = y_ctr - (gh * 0.10 if tall else 0.0)
        for sx in (1, -1):
            kx = sx * (kw * 0.53 + 0.012)
            kz = _nose_z_at_x(lay, kx) + (0.016 if is_bmw_hero else 0.006)
            kyaw = _nose_yaw_at_x(lay, kx)
            # Sculpted 6-vertex hollow chamfered kidney bezel frame (zero flat slab cap!)
            pts_xy = [
                (-kw * 0.44, -kh * 0.50), (kw * 0.44, -kh * 0.50),
                (kw * 0.54, kh * 0.18), (kw * 0.34, kh * 0.50),
                (-kw * 0.34, kh * 0.50), (-kw * 0.54, kh * 0.18),
            ]
            k_m = M(kx, ky, kz, 0, kyaw)
            k_frame_mat = "chrome_dark" if (lay["is_ev"] or lay["prof"]["is_m3"]) else "chrome"
            b.add(_bezel_poly_ring(pts_xy, -0.026, 0.015, 0.018, -0.018, scale_in_x=0.86, scale_in_y=0.86), k_frame_mat, k_m)
            # Deep dark matte recessed cavity floor cleanly inside hollow bezel
            b.add(loft([
                [(p[0] * 0.89, p[1] * 0.89, -0.022) for p in pts_xy],
                [(p[0] * 0.86, p[1] * 0.86, 0.006) for p in pts_xy],
            ]), "#07090d", k_m)
            if not lay["is_ev"]:
                # Crisp vertical inner grille slats catching metallic/satin highlights over dark cavity
                slat_hi_mat = "alu" if lay["prof"]["is_m3"] else "chrome"
                for i in range(-3, 4):
                    bx = i * kw * 0.112
                    abx = abs(bx)
                    if abx <= kw * 0.28:
                        y_top = kh * 0.415
                    else:
                        t_top = _clamp((abx - kw * 0.28) / (kw * 0.18), 0.0, 1.0)
                        y_top = _lerp(kh * 0.415, kh * 0.145, t_top)
                    y_bot = -kh * 0.415
                    sh = max(0.03, y_top - y_bot)
                    sy_c = 0.5 * (y_top + y_bot)
                    b.add(box(0.0085, sh, 0.013), "plastic_black", k_m @ M(bx, sy_c, 0.008), flat=True)
                    b.add(box(0.0050, sh - 0.004, 0.006), slat_hi_mat, k_m @ M(bx, sy_c, 0.0145), flat=True)
        # BMW roundel nose emblem nestled flush onto contoured hood-to-fascia nose wrap
        z_rnd = _nose_z_at_x(lay, 0.0) - 0.015
        y_rnd = lay["y_nose"] - 0.002
        rm_m = M(0.0, y_rnd, z_rnd, pi / 2 - 0.66, 0.0, 0.0)
        b.add(cyl(0.024, 0.024, 0.006, 16), "chrome", rm_m)
        b.add(cyl(0.020, 0.020, 0.007, 16), "#101216", rm_m @ M(0, 0.001, 0))
        for q_ang, q_col in ((0.0, "sign_blue"), (pi, "sign_blue"), (pi * 0.5, "sign_white"), (pi * 1.5, "sign_white")):
            b.add(box(0.013, 0.007, 0.013), q_col, rm_m @ M(cos(q_ang + 0.78) * 0.009, 0.002, sin(q_ang + 0.78) * 0.009), flat=True)

    elif gr in ("merc_star", "merc_classic", "merc_g", "panamericana", "maybach_vert"):
        if gr == "merc_g":
            _curved_strip(gw * 0.88, gh * 0.82, y_ctr, z_rel=-0.008, mat="plastic_black")
            for k in (-1, 0, 1):
                _hbar(gw * 0.82, 0.018, y_ctr + k * gh * 0.24, z_rel=0.010, mat="chrome")
        elif gr in ("panamericana", "maybach_vert"):
            _curved_hex(gw * 0.92, gw * 0.74, gh * (1.06 if gr == "maybach_vert" else 0.90), y_ctr, z_rel=-0.008, mat="plastic_black")
            _curved_hex(gw * 0.96, gw * 0.78, gh * (1.10 if gr == "maybach_vert" else 0.94), y_ctr, z_rel=-0.014, mat="chrome", thick=0.022)
            n_bars = 13 if gr == "maybach_vert" else 11
            for i in range(n_bars):
                bx = (i - (n_bars - 1) * 0.5) * (gw * 0.74 / n_bars)
                b.add(box(0.010, gh * (0.94 if gr == "maybach_vert" else 0.80), 0.014), "chrome", M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.022, 0, _nose_yaw_at_x(lay, bx)), flat=True)
        elif gr == "merc_classic":
            _curved_hex(gw * 0.84, gw * 0.72, gh * 0.94, y_ctr, z_rel=-0.008, mat="plastic_black")
            _curved_hex(gw * 0.88, gw * 0.76, gh * 0.98, y_ctr, z_rel=-0.014, mat="chrome", thick=0.022)
            for k in range(4):
                _hbar(gw * 0.74, 0.011, y_ctr - gh * 0.28 + k * gh * 0.19, z_rel=0.012, mat="chrome")
            b.add(cyl(0.014, 0.014, 0.042, 10), "chrome", M(0, y_ctr + gh * 0.64, zf_c - 0.04))
        else:
            _curved_hex(gw * 0.90, gw * 0.74, gh * 0.84, y_ctr, z_rel=-0.008, mat="plastic_black")
            _curved_hex(gw * 0.94, gw * 0.78, gh * 0.88, y_ctr, z_rel=-0.014, mat="chrome", thick=0.020)
            _hbar(gw * 0.78, 0.020, y_ctr, z_rel=0.012, mat="chrome")

        if gr in ("merc_star", "merc_g", "panamericana"):
            # Hollow dark-backed circular chrome ring + 3-pointed Mercedes star (never a solid coin!)
            sr = gh * 0.28
            b.add(cyl(sr, sr, 0.016, 16), "plastic_black", M(0, y_ctr, zf_c + 0.012, pi / 2, 0, 0))
            ring_pts = [(sr * cos(2 * pi * k / 16), y_ctr + sr * sin(2 * pi * k / 16), zf_c + 0.020) for k in range(17)]
            b.add(sweep(ring_pts, 0.009, 6), "chrome")
            for ang in (0.0, 2.094, 4.188):
                b.add(box(0.009, sr * 0.94, 0.010), "chrome", M(sin(ang) * sr * 0.46, y_ctr + cos(ang) * sr * 0.46, zf_c + 0.022, 0, 0, -ang), flat=True)

    elif gr == "audi_single":
        # True hexagonal Singleframe + 4 HOLLOW overlapping chrome rings
        is_tall = lay["id"] in ("car_audi_a8", "car_audi_q7", "car_audi_q8")
        _curved_hex(gw * 0.96, gw * 0.72, gh * (1.22 if is_tall else 1.08), y=y_ctr - gh * 0.06, z_rel=-0.008, mat="plastic_black")
        _curved_hex(gw * 1.00, gw * 0.76, gh * (1.26 if is_tall else 1.12), y=y_ctr - gh * 0.06, z_rel=-0.014, mat="chrome" if lay["id"] in ("car_audi_a6", "car_audi_a8", "car_audi_q5", "car_audi_q7") else "chrome_dark", thick=0.022)
        if lay["id"] in ("car_audi_a6", "car_audi_a8", "car_audi_q7"):
            for k in range(4):
                _hbar(gw * 0.80, 0.010, y_ctr - gh * 0.40 + k * gh * 0.22, z_rel=0.012, mat="chrome")
        ry_ring = y_ctr + gh * 0.24
        rz_ring = _nose_z_at_x(lay, 0.0) + 0.026
        for i in range(-1, 3):
            cx_r = (i - 0.5) * 0.032
            r_pts = [(cx_r + 0.020 * cos(2 * pi * k / 12), ry_ring + 0.020 * sin(2 * pi * k / 12), rz_ring) for k in range(13)]
            b.add(sweep(r_pts, 0.0045, 5), "chrome")

    elif gr == "kodo":
        # Mazda Kodo 5-point curved shield + sweeping U-wing chrome frame
        _curved_trap(gw * 0.54, gw * 0.94, gh * 1.04, y=y_ctr - gh * 0.06, z_rel=-0.008, mat="plastic_black")
        for sx in (1, -1):
            x_b, x_m, x_e = sx * gw * 0.26, sx * gw * 0.45, sx * gw * 0.62
            b.add(sweep([
                (0.0, y_ctr - gh * 0.54, zf_c + 0.014),
                (x_b, y_ctr - gh * 0.42, _nose_z_at_x(lay, x_b) + 0.012),
                (x_m, y_ctr - gh * 0.02, _nose_z_at_x(lay, x_m) + 0.010),
                (x_e, y_ctr + gh * 0.28, _nose_z_at_x(lay, x_e) + 0.006),
            ], 0.012, 6), "chrome")
        b.add(sweep([(0.022 * cos(2 * pi * k / 12), y_ctr + gh * 0.14 + 0.018 * sin(2 * pi * k / 12), zf_c + 0.020) for k in range(13)], 0.005, 5), "chrome")

    elif gr == "dynamic_shield":
        # Mitsubishi Dynamic Shield: tapered grille + swept chrome C-boomerangs
        _curved_trap(gw * 0.66, gw * 0.80, gh * 1.02, y=y_ctr, z_rel=-0.008, mat="plastic_black")
        for sx in (1, -1):
            x_o, x_i = sx * gw * 0.50, sx * gw * 0.34
            b.add(sweep([
                (x_o, y_ctr + gh * 0.36, _nose_z_at_x(lay, x_o) + 0.008),
                (x_i, y_ctr + gh * 0.04, _nose_z_at_x(lay, x_i) + 0.012),
                (x_o, y_ctr - gh * 0.38, _nose_z_at_x(lay, x_o) + 0.006),
            ], 0.015, 6), "chrome")
        for k in range(3):
            _hbar(gw * 0.60, 0.012, y_ctr - gh * 0.22 + k * gh * 0.22, z_rel=0.012, mat="alu")

    elif gr == "tiger_nose":
        # Authentic Kia pinched bowtie Tiger Nose surround + inner dark slats + flush nose-bridge Kia emblem plinth
        hw_g = gw * 0.44
        xs = [hw_g * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
        b.add(solid_loft([
            [(x, y_ctr - gh * (0.24 if abs(x) < 0.05 else 0.38), _nose_z_at_x(lay, x) + 0.006) for x in xs],
            [(x, y_ctr + gh * (0.24 if abs(x) < 0.05 else 0.38), _nose_z_at_x(lay, x) + 0.006) for x in xs],
        ], thick=0.030), "plastic_black")
        for row_t in (-0.12, 0.06):
            _hbar(gw * 0.78, 0.010, y_ctr + gh * row_t, z_rel=0.008, mat="steel_dark")
        for sign_y in (1, -1):
            b.add(sweep([
                (xs[0], y_ctr + sign_y * gh * 0.39, _nose_z_at_x(lay, xs[0]) + 0.018),
                (xs[1], y_ctr + sign_y * gh * 0.37, _nose_z_at_x(lay, xs[1]) + 0.020),
                (0.0, y_ctr + sign_y * gh * 0.23, zf_c + 0.008),
                (xs[3], y_ctr + sign_y * gh * 0.37, _nose_z_at_x(lay, xs[3]) + 0.020),
                (xs[4], y_ctr + sign_y * gh * 0.39, _nose_z_at_x(lay, xs[4]) + 0.018),
            ], 0.009, 6), "chrome")
        y_kia = min(lay["y_nose"] - 0.034, y_ctr + gh * 0.36)
        _add_brand_emblem(b, lay["brand"], 0.0, y_kia, _nose_surface_z(lay, y_kia) + 0.004, pitch=0.18, scale=0.92)

    elif gr == "cascading":
        # Hyundai cascading hexagonal honeycomb grille + chrome-bezeled dark H plinth
        _curved_hex(gw * 0.96, gw * 0.72, gh * 1.06, y=y_ctr - gh * 0.06, z_rel=-0.008, mat="plastic_black")
        _curved_hex(gw * 1.00, gw * 0.76, gh * 1.10, y=y_ctr - gh * 0.06, z_rel=-0.014, mat="chrome_dark", thick=0.020)
        for row in (-1, 0, 1):
            _hbar(gw * 0.80, 0.010, y_ctr - gh * 0.06 + row * gh * 0.24, z_rel=0.012, mat="steel_dark")
        _add_brand_emblem(b, lay["brand"], 0.0, y_ctr + gh * 0.24, zf_c + 0.016, scale=1.0)

    elif gr == "trapezoid":
        # Toyota / Isuzu / Peugeot wide lower trapezoidal mouth + upper slim bar
        _curved_trap(gw * 0.98, gw * 0.72, gh * 0.98, y=y_ctr - gh * 0.10, z_rel=-0.008, mat="plastic_black")
        for k in range(3):
            _hbar(gw * (0.86 - k * 0.08), 0.011, y_ctr - gh * 0.32 + k * gh * 0.22, z_rel=0.012, mat="steel_dark")
        _hbar(gw * 0.76, 0.016, y_ctr + gh * 0.38, z_rel=0.012, mat="chrome")
        b.add(box(0.062, 0.040, 0.014), "chrome", M(0, y_ctr + gh * 0.36, zf_c + 0.018), flat=True)

    elif gr == "hex_bar":
        # Hexagonal framed grille (Toyota Fortuner/Hilux, Subaru, MG ZS, Suzuki Swift)
        _curved_hex(gw * 0.92, gw * 0.68, gh * 0.96, y=y_ctr - gh * 0.04, z_rel=-0.008, mat="plastic_black")
        _curved_hex(gw * 0.96, gw * 0.72, gh * 1.00, y=y_ctr - gh * 0.04, z_rel=-0.014, mat="chrome_dark", thick=0.020)
        _hbar(gw * 0.86, 0.022, y_ctr + gh * 0.04, z_rel=0.012, mat="chrome")
        b.add(box(0.066, 0.042, 0.016), "chrome", M(0, y_ctr + gh * 0.04, zf_c + 0.020), flat=True)

    elif gr == "mustang":
        # Iconic Ford Mustang wide black trapezoidal honeycomb mouth + chrome pony corral bar
        _curved_trap(gw * 0.76, gw * 0.92, gh * 0.92, y=y_ctr, z_rel=-0.006, mat="plastic_black")
        _curved_trap(gw * 0.80, gw * 0.96, gh * 0.96, y=y_ctr, z_rel=-0.014, mat="chrome_dark", thick=0.020)
        for sx in (1, -1):
            b.add(box(0.014, gh * 0.68, 0.016), "chrome", M(sx * gw * 0.24, y_ctr, _nose_z_at_x(lay, sx * gw * 0.24) + 0.018), flat=True)
        b.add(box(0.095, 0.042, 0.016), "chrome", M(0, y_ctr, zf_c + 0.020), flat=True)

    elif gr == "camaro":
        # Aggressive Chevy Camaro slim upper grille slot + wide lower trapezoid intake + gold bowtie
        _curved_strip(gw * 0.90, gh * 0.30, y=y_ctr + gh * 0.30, z_rel=-0.006, mat="plastic_black")
        _curved_trap(gw * 0.96, gw * 0.76, gh * 0.70, y=y_ctr - gh * 0.34, z_rel=-0.006, mat="plastic_black")
        _hbar(gw * 0.84, 0.024, y_ctr + gh * 0.02, z_rel=0.012, mat="paint", thick=0.024)
        b.add(box(0.092, 0.032, 0.016), "gold_leaf", M(0, y_ctr + gh * 0.30, zf_c + 0.018), flat=True)

    elif gr == "truck_slat":
        # Commercial cab-over horizontal louver grille + corner cheek vents
        _curved_strip(gw * 0.92, gh * 0.78, y=y_ctr, z_rel=-0.006, mat="plastic_black")
        for k in range(3):
            _hbar(gw * 0.86, 0.016, y_ctr - gh * 0.22 + k * gh * 0.22, z_rel=0.012, mat="chrome" if k == 2 else "steel_dark")
        b.add(box(0.070, 0.036, 0.014), "chrome", M(0, y_ctr + gh * 0.30, zf_c + 0.018), flat=True)

    elif gr == "aston_oval":
        # Sleek curved Aston Martin / Ford oval 5-bar grille
        _curved_hex(gw * 0.92, gw * 0.70, gh * 0.86, y=y_ctr - gh * 0.04, z_rel=-0.008, mat="plastic_black")
        _curved_hex(gw * 0.96, gw * 0.74, gh * 0.90, y=y_ctr - gh * 0.04, z_rel=-0.014, mat="chrome", thick=0.018)
        for k in range(4):
            _hbar(gw * 0.80, 0.010, y_ctr - gh * 0.28 + k * gh * 0.16, z_rel=0.012, mat="chrome")

    elif gr in ("mini_oval", "round"):
        if lay["is_round_bug"]:
            # Fiat 500 iconic split chrome mustache whisker + lower smile intake
            _curved_strip(gw * 0.76, gh * 0.42, y=y_ctr - gh * 0.28, z_rel=-0.006, mat="plastic_black")
            _hbar(gw * 0.82, 0.018, y_ctr + gh * 0.24, z_rel=0.014, mat="chrome")
            b.add(cyl(0.028, 0.028, 0.014, 12), "sign_red", M(0, y_ctr + gh * 0.24, zf_c + 0.020, pi / 2, 0, 0))
        else:
            # MINI Cooper rounded hexagonal/oval mouth + horizontal bar + lower lip
            _curved_hex(gw * 0.88, gw * 0.68, gh * 0.84, y=y_ctr - gh * 0.06, z_rel=-0.008, mat="plastic_black")
            _curved_hex(gw * 0.92, gw * 0.72, gh * 0.88, y=y_ctr - gh * 0.06, z_rel=-0.014, mat="chrome", thick=0.018)
            _hbar(gw * 0.78, 0.024, y_ctr - gh * 0.04, z_rel=0.012, mat="paint")

    elif gr == "peugeot_fang":
        _backing(gw * 0.88, gh * 0.92)
        for k in range(8):
            bx = (k - 3.5) * gw * 0.092
            for row in (-1, 0, 1):
                b.add(box(0.020, 0.012, 0.012), "chrome", M(bx, y_ctr + row * gh * 0.24, _nose_z_at_x(lay, bx) + 0.014, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "peugeot_smile":
        _curved_trap(gw * 0.94, gw * 0.72, gh * 0.84, y=y_ctr - gh * 0.12, z_rel=-0.008, mat="plastic_black")
        _hbar(gw * 0.84, 0.014, y_ctr - gh * 0.12, z_rel=0.014, mat="chrome")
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
        _curved_hex(gw * 0.84, gw * 0.68, gh * 0.84, y=y_ctr, z_rel=-0.008, mat="plastic_black")
        _curved_hex(gw * 0.88, gw * 0.72, gh * 0.88, y=y_ctr, z_rel=-0.014, mat="chrome", thick=0.020)
        for i in range(-4, 5):
            bx = i * gw * 0.082
            b.add(box(0.012, gh * 0.74, 0.014), "plastic_black", M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.026, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "vw_bar":
        _backing(gw * 0.90, gh * 0.58)
        for k in range(3):
            _hbar(gw * 0.88, 0.010, y_ctr - gh * 0.16 + k * gh * 0.16, z_rel=0.014, mat="chrome")
        b.add(sweep([(0.036 * cos(2 * pi * k / 12), y_ctr + 0.036 * sin(2 * pi * k / 12), zf_c + 0.022) for k in range(13)], 0.007, 5), "chrome")
    elif gr == "honda_wing":
        _backing(gw * 0.86, gh * 0.72, mat="#0c0f14")
        for row_h in (-0.18, -0.04):
            _hbar(gw * 0.78, 0.009, y_ctr + gh * row_h, z_rel=0.009, mat="steel_dark")
        _hbar(gw * 0.98, 0.022, y_ctr + gh * 0.25, z_rel=0.014, mat="chrome", thick=0.016)
        _add_brand_emblem(b, "Honda", 0.0, y_ctr + gh * 0.05, zf_c + 0.019, scale=1.0)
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
        _curved_hex(gw * 0.94, gw * 0.78, gh * 1.00, y=y_ctr, z_rel=-0.008, mat="plastic_black")
        _hbar(gw * 0.94, 0.036, y_ctr, z_rel=0.014, mat="steel_dark", thick=0.018)
        b.add(box(0.105, 0.044, 0.016), "sign_blue", M(0, y_ctr, zf_c + 0.024), flat=True)
    elif gr == "rr_pantheon":
        # Rolls-Royce Pantheon temple grille: hollow chrome temple frame, deep dark core, 15 fine vertical bars + Spirit of Ecstasy
        pw = gw * 0.68
        ph = gh * 1.38
        py_rr = y_ctr + gh * 0.14
        rr_m = M(0.0, py_rr, zf_0 + 0.010)
        poly_rr = [(-pw * 0.5, -ph * 0.5), (pw * 0.5, -ph * 0.5), (pw * 0.5, ph * 0.5), (-pw * 0.5, ph * 0.5)]
        b.add(_bezel_poly_ring(poly_rr, -0.024, 0.021, 0.024, -0.018, scale_in_x=0.87, scale_in_y=0.85), "chrome", rr_m)
        # Classical Pantheon pediment top lintel + RR badge plaque
        b.add(hs_bevel(box(pw * 1.04, 0.028, 0.042), 0.004, 2), "chrome", rr_m @ M(0.0, ph * 0.485, 0.006))
        b.add(box(0.024, 0.026, 0.008), "#101216", rr_m @ M(0.0, ph * 0.485, 0.025), flat=True)
        # Deep dark recessed backing cavity inside hollow temple frame
        b.add(box(pw * 0.88, ph * 0.86, 0.026), "#07080b", rr_m @ M(0.0, 0.0, -0.002), flat=True)
        # 15 crisp fine vertical chrome Pantheon vane bars over dark shadow spines
        n_rr = 15
        for i in range(n_rr):
            bx = (i - (n_rr - 1) * 0.5) * (pw * 0.78 / (n_rr - 1))
            b.add(box(0.008, ph * 0.83, 0.010), "steel_dark", rr_m @ M(bx, -0.004, 0.013), flat=True)
            b.add(box(0.0055, ph * 0.83, 0.008), "chrome", rr_m @ M(bx, -0.004, 0.019), flat=True)
        # Sculpted Spirit-of-Ecstasy hood mascot silhouette atop Pantheon pediment
        y_so = py_rr + ph * 0.502
        z_so = zf_0 + 0.014
        b.add(cyl(0.015, 0.018, 0.007, 14), "chrome", M(0.0, y_so + 0.0035, z_so))
        b.add(cyl(0.010, 0.013, 0.005, 12), "chrome", M(0.0, y_so + 0.009, z_so))
        # Forward-leaning sculpted torso + head + flowing robe
        b.add(cyl(0.0052, 0.0082, 0.030, 10), "chrome", M(0.0, y_so + 0.023, z_so + 0.006, 0.42, 0.0, 0.0))
        b.add(sphere(0.0052, 10, 8), "chrome", M(0.0, y_so + 0.039, z_so + 0.013))
        b.add(loft([
            [(-0.005, y_so + 0.011, z_so + 0.003), (0.005, y_so + 0.011, z_so + 0.003), (0.003, y_so + 0.016, z_so - 0.005), (-0.003, y_so + 0.016, z_so - 0.005)],
            [(-0.003, y_so + 0.022, z_so - 0.012), (0.003, y_so + 0.022, z_so - 0.012), (0.001, y_so + 0.025, z_so - 0.022), (-0.001, y_so + 0.025, z_so - 0.022)],
        ], caps=True), "chrome")
        # Twin swept-back feathered wings catching rim highlights
        for sx_w in (1, -1):
            b.add(loft([
                [(sx_w * 0.003, y_so + 0.026, z_so + 0.006), (sx_w * 0.005, y_so + 0.033, z_so + 0.008), (sx_w * 0.002, y_so + 0.033, z_so + 0.005), (sx_w * 0.002, y_so + 0.026, z_so + 0.003)],
                [(sx_w * 0.011, y_so + 0.035, z_so - 0.007), (sx_w * 0.013, y_so + 0.044, z_so - 0.005), (sx_w * 0.010, y_so + 0.044, z_so - 0.008), (sx_w * 0.009, y_so + 0.035, z_so - 0.010)],
                [(sx_w * 0.018, y_so + 0.041, z_so - 0.021), (sx_w * 0.020, y_so + 0.050, z_so - 0.020), (sx_w * 0.017, y_so + 0.050, z_so - 0.023), (sx_w * 0.016, y_so + 0.041, z_so - 0.024)],
                [(sx_w * 0.023, y_so + 0.038, z_so - 0.034), (sx_w * 0.025, y_so + 0.043, z_so - 0.034), (sx_w * 0.023, y_so + 0.043, z_so - 0.036), (sx_w * 0.022, y_so + 0.038, z_so - 0.036)],
            ], caps=True), "chrome")
    elif gr == "bentley_mesh":
        _backing(gw * 0.82, gh * 1.04, mat="chrome")
        _hbar(gw * 0.76, gh * 0.94, y_ctr, z_rel=0.010, mat="steel_dark", thick=0.022)
        b.add(box(0.016, gh * 0.94, 0.018), "chrome", M(0, y_ctr, zf_c + 0.016), flat=True)
    elif gr == "maserati_trident":
        _curved_hex(gw * 0.86, gw * 0.72, gh * 0.92, y=y_ctr, z_rel=-0.008, mat="plastic_black")
        for i in range(-4, 5):
            bx = i * gw * 0.088
            b.add(box(0.012, gh * 0.80, 0.016), "chrome", M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.026, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr in ("porsche_low", "ferrari_wide", "lambo_y"):
        if gr == "porsche_low" and lay["body"] in ("suv", "sedan"):
            y_no_p = lay["y_nose"]
            y_air_p = _clamp(y_ctr - gh * 0.48, lay["h0"] + 0.125, lay["h0"] + 0.195)
            if lay["body"] == "suv":
                _backing(gw * 0.90, gh * 0.44, y=y_ctr - gh * 0.28, z=zf_c - 0.010)
                for k_sl in (-0.36, -0.20):
                    _hbar(gw * 0.84, 0.012, y_ctr + gh * k_sl, z_rel=-0.001, mat="steel_dark", thick=0.010)
            y_em = _clamp(y_ctr + gh * 0.34, y_air_p + 0.10, y_no_p - 0.036)
            dy_em = max(0.06, y_no_p - y_air_p)
            t_em = _clamp((y_em - y_air_p) / dy_em, 0.0, 1.0)
            n_top = -0.052 if (not lay["is_boxy"] and not lay["is_cabover"]) else -0.022
            n_mid = -0.020 if (not lay["is_boxy"] and not lay["is_cabover"]) else -0.012
            z_off_em = _lerp(0.004, n_mid, t_em / 0.55) if t_em <= 0.55 else _lerp(n_mid, n_top, (t_em - 0.55) / 0.45)
            dz_dy_em = ((n_mid - 0.004) / (0.55 * dy_em)) if t_em <= 0.55 else ((n_top - n_mid) / (0.45 * dy_em))
            _add_brand_emblem(b, lay["brand"], 0.0, y_em, zf_0 + z_off_em + 0.016, pitch=atan2(dz_dy_em, 1.0), scale=0.84)
        else:
            _backing(gw * 0.94, gh * 0.54, y=y_ctr - gh * 0.24)
            if gr == "lambo_y":
                for sx in (1, -1):
                    lx_y = sx * gw * 0.36
                    b.add(box(gw * 0.24, 0.024, 0.018), "plastic_black", M(lx_y, y_ctr - gh * 0.16, _nose_z_at_x(lay, lx_y) + 0.012, 0, _nose_yaw_at_x(lay, lx_y), sx * 0.42), flat=True)
    elif gr in ("uaz_slat", "vert_slat"):
        _backing(gw * 0.84, gh * 0.88, mat="paint" if gr == "uaz_slat" else "plastic_black")
        n_sl = 5 if lay["prof"]["is_bj212"] else (7 if gr == "uaz_slat" else 6)
        for i in range(n_sl):
            bx = (i - (n_sl - 1) * 0.5) * (gw * 0.70 / n_sl)
            b.add(box(0.022, gh * 0.72, 0.016), "plastic_black" if gr == "uaz_slat" else "chrome", M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.026, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "corrugated_flat":
        _backing(gw * 0.80, gh * 0.76, mat="paint")
        for k in range(5):
            _hbar(gw * 0.70, 0.012, y_ctr - gh * 0.26 + k * gh * 0.13, z_rel=0.014, mat="steel_dark")
    elif gr == "ev_pixel":
        _backing(gw * 0.90, gh * 0.56)
        for i in range(-5, 6):
            bx = i * gw * 0.080
            b.add(box(0.030, 0.022, 0.014), "led_drl", M(bx, y_ctr + gh * 0.16, _nose_z_at_x(lay, bx) + 0.018, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "param_jewel":
        _curved_trap(gw * 0.82, gw * 0.98, gh * 0.96, y=y_ctr, z_rel=-0.008, mat="plastic_black")
        for row in (-1, 0, 1):
            for col in range(-4, 5):
                if row == 1 and col == 0:
                    continue
                bx = col * gw * 0.092
                b.add(box(0.042, 0.026, 0.014), "chrome_dark", M(bx, y_ctr + row * gh * 0.24, _nose_z_at_x(lay, bx) + 0.018, 0, _nose_yaw_at_x(lay, bx), 0.4), flat=True)
        _add_brand_emblem(b, lay["brand"], 0.0, y_ctr + gh * 0.22, _nose_z_at_x(lay, 0.0) + 0.020, scale=1.02)
    elif gr == "byd_bar":
        _backing(gw * 0.82, gh * 0.54, y=y_ctr - gh * 0.10)
        _hbar(gw * 0.96, 0.038, y_ctr + gh * 0.20, z_rel=0.014, mat="alu", thick=0.018)
    elif gr == "chrome_shield":
        _curved_trap(gw * 0.72, gw * 0.96, gh * 1.28, y=y_ctr - gh * 0.12, z_rel=-0.006, mat="chrome")
        for row in range(4):
            for col in range(-3, 4):
                bx = col * gw * 0.115
                b.add(box(0.052, 0.030, 0.016), "steel_dark", M(bx, y_ctr + gh * 0.34 - row * gh * 0.26, _nose_z_at_x(lay, bx) + 0.028, 0, _nose_yaw_at_x(lay, bx)), flat=True)
    elif gr == "vintage_chrome":
        _backing(gw * 0.94, gh * 0.84, mat="grille_cavity")
        for sx in (1, -1):
            fx = sx * gw * 0.47
            b.add(hs_bevel(box(0.022, gh * 0.86, 0.026), 0.004, 2), "chrome",
                  M(fx, y_ctr, _nose_z_at_x(lay, fx) + 0.026, 0, _nose_yaw_at_x(lay, fx)))
        _hbar(gw * 0.96, 0.022, y_ctr + gh * 0.42, z_rel=0.026, mat="chrome")
        _hbar(gw * 0.96, 0.022, y_ctr - gh * 0.42, z_rel=0.026, mat="chrome")
        for i in range(-5, 6):
            bx = i * gw * 0.078
            bw = 0.020 if i == 0 else 0.012
            b.add(box(bw, gh * 0.78, 0.022), "chrome",
                  M(bx, y_ctr, _nose_z_at_x(lay, bx) + 0.026, 0, _nose_yaw_at_x(lay, bx)), flat=True)
        _hbar(gw * 0.94, 0.016, y_ctr, z_rel=0.020, mat="chrome")
    else:  # wide_slat (distinct chrome twin-bar + lower mesh)
        _backing(gw * 0.88, gh * 0.82)
        for k in range(4):
            _hbar(gw * 0.82, 0.013, y_ctr - gh * 0.24 + k * gh * 0.16, z_rel=0.014, mat=("chrome" if k in (1, 2) else "steel_dark"))


def _build_headlamps(b, g, lay, y_lamp):
    """Build layered front headlamps: dark reflector bucket, chrome projector shrouds, LED pupils/DRLs behind clear glass lenses."""
    W = lay["W"]
    lm = lay["st"].get("lamps", "sharp")
    gr = lay["st"].get("grille", "")
    prof = lay["prof"]
    lw = _clamp(W * 0.175, 0.27, 0.34)
    xf_lim = _side_section_x(lay, lay["L"] * 0.50 - lay["nose_sweep"])[3] - 0.022
    lx = W * 0.345

    def _curved_lamp(x0, x1, y, h, z_rel=0.0, mat="plastic_black", thick=0.022, target=None):
        xs = [_lerp(x0, x1, k / 3.0) for k in range(4)]
        (target or b).add(solid_loft([
            [(x, y - h * 0.5, _nose_z_at_x(lay, x) + z_rel) for x in xs],
            [(x, y + h * 0.5, _nose_z_at_x(lay, x) + z_rel) for x in xs],
        ], thick=thick), mat)

    def _add_projector(px, py, r_shroud=0.020, shroud_mat="chrome", led_mat="led_drl", z_off=0.0, pitch_off=0.0):
        pz = _nose_z_at_x(lay, px) + z_off
        pyaw = _nose_yaw_at_x(lay, px)
        pm = M(px, py, pz, 0, pyaw, 0) @ M(0, 0, 0, pi / 2 + pitch_off, 0, 0)
        ring_mat = "alu" if shroud_mat == "chrome_dark" else shroud_mat
        b.add(cyl(r_shroud * 1.07, r_shroud * 1.05, 0.008, 16), "grille_gloss", pm @ M(0, 0.0045, 0))
        b.add(_revolve_ring_y([
            (r_shroud, 0.0055), (r_shroud * 0.97, 0.0114),
            (r_shroud * 0.72, 0.0118), (r_shroud * 0.67, 0.0055),
        ], 16), ring_mat, pm)
        b.add(_revolve_ring_y([
            (r_shroud * 0.69, 0.0055), (r_shroud * 0.69, 0.0102),
            (r_shroud * 0.45, 0.0102), (r_shroud * 0.43, 0.0055),
        ], 16), "grille_gloss", pm)
        b.add(_convex_lens_dome(r_shroud * 0.45, 0.0042, 0.0086, seg=16, rings=3), led_mat, pm)

    for sx in (1, -1):
        x_out_abs = min(xf_lim, lx + lw * 0.5)
        x_in_abs = max(xf_lim * 0.44, x_out_abs - lw)
        xi = sx * x_in_abs
        xo = sx * x_out_abs
        cx = 0.5 * (xi + xo)
        cz = _nose_z_at_x(lay, cx)
        yaw = _nose_yaw_at_x(lay, cx)

        if lm in ("round", "round_pod", "round_frog", "quad_round"):
            r_out = 0.076 if lm == "round_frog" else 0.064
            if lm == "quad_round":
                p_tilt = -0.14 if not lay["is_boxy"] else 0.0
                z_sh = -0.016 if not lay["is_boxy"] else 0.0
                for off, rr in ((-0.055, 0.054), (0.060, 0.044)):
                    px = cx + sx * off
                    pz = _nose_z_at_x(lay, px) + z_sh
                    pyaw = _nose_yaw_at_x(lay, px)
                    qm = M(px, y_lamp, pz, 0, pyaw, 0) @ M(0, 0, 0, pi / 2 + p_tilt, 0, 0)
                    b.add(cyl(rr + 0.010, rr + 0.010, 0.022, 14), "chrome", qm @ M(0, -0.004, 0))
                    b.add(cyl(rr * 0.92, rr * 0.92, 0.016, 14), "plastic_black", qm @ M(0, -0.001, 0))
                    _add_projector(px, y_lamp, r_shroud=rr * 0.52, shroud_mat="chrome", led_mat="glass_lamp", z_off=z_sh, pitch_off=p_tilt)
                    g.add(cyl(rr, rr, 0.005, 14), "glass", qm @ M(0, 0.016, 0))
            elif lm == "round_pod":
                px = xo - sx * 0.02
                pz = _nose_z_at_x(lay, px) + 0.012
                pm_pod = M(px, y_lamp + 0.02, pz, 0, yaw, 0) @ M(0, 0, 0, pi / 2, 0, 0)
                b.add(cyl(r_out + 0.012, r_out + 0.012, 0.042, 14), "paint", pm_pod, tint=1)
                b.add(cyl(r_out * 0.92, r_out * 0.92, 0.018, 14), "plastic_black", pm_pod @ M(0, 0.012, 0))
                b.add(cyl(r_out * 0.54, r_out * 0.44, 0.012, 12), "chrome", pm_pod @ M(0, 0.016, 0))
                b.add(cyl(r_out * 0.34, r_out * 0.28, 0.010, 12), "glass_lamp", pm_pod @ M(0, 0.018, 0))
                g.add(cyl(r_out, r_out, 0.005, 14), "glass", pm_pod @ M(0, 0.026, 0))
            elif lm == "round_frog":
                # Porsche 911: laid-back PDLS frog-eye lamp pod nestled flush & proud inside curvy cannon-barrel fender crown
                r_p = 0.068
                cx_p = sx * _lerp(W * 0.30, xf_lim - 0.030, 0.50)
                yaw_p = _nose_yaw_at_x(lay, cx_p) * 1.06
                y_f_p = _belt_y_at(lay, _nose_z_at_x(lay, cx_p) - 0.04)
                y_p = _lerp(lay["y_nose"], y_f_p, 0.56)
                z_p = _nose_z_at_x(lay, cx_p) - 0.015
                p_tilt = -0.58
                pod_m = M(cx_p, y_p, z_p, 0, yaw_p, 0) @ M(0, 0, 0, pi / 2 + p_tilt, 0, 0)
                # Tapered curvy cannon-barrel fender crown fairing blending cleanly rearward into front arch ridge
                barrel_secs = []
                for kb, tb in enumerate((0.0, 0.32, 0.68, 1.0)):
                    yb_c = _lerp(-0.004, -0.155, tb)
                    rb_c = _lerp(r_p + 0.008, r_p + 0.026, _smoothstep(tb))
                    sec_b = []
                    for ka in range(20):
                        ang = 2.0 * pi * ka / 20
                        sec_b.append((rb_c * cos(ang), yb_c, rb_c * (1.05 if sin(ang) < 0 else 1.02) * sin(ang)))
                    barrel_secs.append(sec_b)
                b.add(loft(barrel_secs, caps=True), "paint", pod_m, tint=1)
                # Hollow beveled dark-chrome collar ring (20 segments) framing recessed reflector bucket & PDLS quad DRLs
                n_ring = 20
                r_o_ring = r_p + 0.008
                r_i_ring = r_p * 0.87
                ring_secs = []
                for k in range(n_ring):
                    ang = 2.0 * pi * k / n_ring
                    ca, sa = cos(ang), sin(ang)
                    ring_secs.append([
                        (r_o_ring * ca, -0.002, r_o_ring * sa),
                        ((r_o_ring - 0.001) * ca, 0.013, (r_o_ring - 0.001) * sa),
                        ((r_i_ring + 0.002) * ca, 0.015, (r_i_ring + 0.002) * sa),
                        (r_i_ring * ca, -0.002, r_i_ring * sa),
                    ])
                V_rg, F_rg = [], []
                for k in range(n_ring):
                    for pt in ring_secs[k]:
                        V_rg.append(pt)
                for k in range(n_ring):
                    k2 = (k + 1) % n_ring
                    for j in range(4):
                        j2 = (j + 1) % 4
                        F_rg.append((k * 4 + j, k2 * 4 + j, k2 * 4 + j2, k * 4 + j2))
                b.add((V_rg, F_rg), "chrome_dark", pod_m)
                b.add(cyl(r_p * 0.90, r_p * 0.90, 0.014, 20), "plastic_black", pod_m @ M(0, 0.0, 0))
                b.add(_revolve_ring_y([
                    (r_p * 0.53, 0.0055), (r_p * 0.51, 0.0120),
                    (r_p * 0.36, 0.0124), (r_p * 0.34, 0.0055),
                ], 20), "chrome", pod_m)
                b.add(_revolve_ring_y([
                    (r_p * 0.36, 0.0055), (r_p * 0.36, 0.0106),
                    (r_p * 0.24, 0.0106), (r_p * 0.23, 0.0055),
                ], 16), "#050608", pod_m)
                b.add(_convex_lens_dome(r_p * 0.245, 0.0042, 0.0088, seg=16, rings=3), "led_drl", pod_m)
                for dx_d, dy_d in ((-0.029, 0.029), (0.029, 0.029), (-0.029, -0.029), (0.029, -0.029)):
                    b.add(box(0.011, 0.006, 0.011), "led_drl", pod_m @ M(dx_d, 0.0112, dy_d), flat=True)
                g.add(cyl(r_p * 0.90, r_p * 0.90, 0.004, 20), "glass", pod_m @ M(0, 0.017, 0))
            else:
                if prof["is_g_wagon"]:
                    # Mercedes G-Class chamfered square-rounded fender nacelle pod housing circular lamp
                    y_l = y_lamp - 0.004
                    z_l = cz - 0.004
                    p_tilt = 0.0
                    nac_m = M(cx, y_l, z_l - 0.016, 0, yaw, 0)
                    b.add(hs_bevel(box(r_out * 2.55, r_out * 2.35, 0.056), 0.018, 2), "paint", nac_m, tint=1)
                    b.add(hs_bevel(box(r_out * 2.18, r_out * 2.02, 0.020), 0.012, 2), "plastic_black", nac_m @ M(0, 0, 0.020))
                elif prof["is_mini"] or prof["is_round_bug"] or prof.get("is_minio"):
                    # MINI Cooper / Fiat 500: coaxial beveled chrome collar & deep 7mm recessed reflector bucket nested cleanly below clamshell seam
                    r_out = 0.058 if (prof["is_mini"] or prof["is_round_bug"]) else r_out
                    y_l = lay["y_nose"] - (0.070 if (prof["is_mini"] or prof["is_round_bug"]) else 0.060)
                    z_l = cz - 0.020
                    p_tilt = -0.22 if prof["is_mini"] else -0.20
                    pod_f_m = M(cx, y_l, z_l, 0, yaw, 0) @ M(0, 0, 0, pi / 2 + p_tilt, 0, 0)
                    # Wider rear base embedded into fascia tapering cleanly to chrome collar seat (no inverted rim overhang)
                    b.add(cyl(r_out + 0.012, r_out + 0.025, 0.068, 20), "paint", pod_f_m @ M(0, -0.034, 0), tint=1)
                else:
                    y_l = y_lamp
                    p_tilt = -0.16 if not lay["is_boxy"] else 0.0
                    z_l = cz - (0.018 if not lay["is_boxy"] else 0.0)
                lamp_m = M(cx, y_l, z_l, 0, yaw, 0) @ M(0, 0, 0, pi / 2 + p_tilt, 0, 0)
                if prof["is_mini"] or prof["is_round_bug"] or prof.get("is_minio"):
                    # True hollow 20-segment annular chrome bezel collar + 7mm deeper recessed reflector bucket (zero dark rim crescent!)
                    n_ring = 20
                    r_o_ring = r_out + 0.012
                    r_i_ring = r_out * 0.87
                    V_rg, F_rg = [], []
                    for k in range(n_ring):
                        ang = 2.0 * pi * k / n_ring
                        ca, sa = cos(ang), sin(ang)
                        for rad, yy in (
                            (r_o_ring, -0.008),
                            (r_o_ring - 0.001, 0.007),
                            (r_i_ring + 0.002, 0.009),
                            (r_i_ring, -0.007),
                        ):
                            V_rg.append((rad * ca, yy, rad * sa))
                    for k in range(n_ring):
                        k2 = (k + 1) % n_ring
                        for j in range(4):
                            j2 = (j + 1) % 4
                            F_rg.append((k * 4 + j, k2 * 4 + j, k2 * 4 + j2, k * 4 + j2))
                    b.add((V_rg, F_rg), "chrome", lamp_m)
                    # Reflector bucket recessed 7-8mm deeper inside chrome bezel collar (front at +0.001 vs bezel lip +0.009)
                    b.add(cyl(r_out * 0.90, r_out * 0.90, 0.014, 20), "plastic_black", lamp_m @ M(0, -0.006, 0))
                    b.add(cyl(r_out * 0.48, r_out * 0.40, 0.010, 14), "chrome", lamp_m @ M(0, 0.001, 0))
                    b.add(cyl(r_out * 0.28, r_out * 0.23, 0.009, 14), "glass_lamp", lamp_m @ M(0, 0.003, 0))
                    if prof["is_round_bug"]:
                        r_pts = [tuple(lamp_m @ Vector((r_out * 0.72 * cos(2 * pi * k / 16), 0.004, r_out * 0.72 * sin(2 * pi * k / 16)))) for k in range(17)]
                        b.add(sweep(r_pts, 0.004, 5), "led_drl")
                        xf_bug = cx - sx * 0.03
                        zf_bug = _nose_z_at_x(lay, xf_bug) - 0.008
                        bug_m = M(xf_bug, y_l - 0.094, zf_bug, 0, _nose_yaw_at_x(lay, xf_bug), 0) @ M(0, 0, 0, pi / 2 - 0.14, 0, 0)
                        b.add(cyl(0.034, 0.036, 0.020, 14), "chrome", bug_m @ M(0, -0.003, 0))
                        b.add(cyl(0.027, 0.027, 0.022, 14), "glass_lamp", bug_m @ M(0, 0.001, 0))
                    elif prof["is_mini"]:
                        # MINI Cooper signature circular LED halo DRL ring recessed inside chrome collar
                        r_pts = [tuple(lamp_m @ Vector((r_out * 0.74 * cos(2 * pi * k / 16), 0.004, r_out * 0.74 * sin(2 * pi * k / 16)))) for k in range(17)]
                        b.add(sweep(r_pts, 0.0038, 5), "led_drl")
                    g.add(cyl(r_out * 0.89, r_out * 0.89, 0.004, 20), "glass", lamp_m @ M(0, 0.011, 0))
                else:
                    b.add(cyl(r_out + 0.011, r_out + 0.011, 0.022, 16), "chrome", lamp_m @ M(0, -0.004, 0))
                    b.add(cyl(r_out * 0.94, r_out * 0.94, 0.016, 16), "plastic_black", lamp_m @ M(0, -0.001, 0))
                    b.add(cyl(r_out * 0.50, r_out * 0.42, 0.011, 12), "chrome", lamp_m @ M(0, 0.005, 0))
                    b.add(cyl(r_out * 0.30, r_out * 0.25, 0.010, 12), "glass_lamp", lamp_m @ M(0, 0.007, 0))
                    if not prof["is_g_wagon"]:
                        ind_x = xo - sx * 0.02
                        ind_m = M(ind_x, y_l - 0.044, _nose_z_at_x(lay, ind_x) - 0.008, 0, _nose_yaw_at_x(lay, ind_x), 0) @ M(0, 0, 0, pi / 2 + p_tilt, 0, 0)
                        b.add(cyl(0.015, 0.015, 0.012, 8), "lens_amber", ind_m)
                    g.add(cyl(r_out, r_out, 0.005, 16), "glass", lamp_m @ M(0, 0.014, 0))

        elif lm == "porsche_oval":
            _curved_lamp(xi, xo, y_lamp + 0.01, 0.072, z_rel=-0.004, mat="plastic_black", thick=0.020)
            _add_projector(cx, y_lamp + 0.01, r_shroud=0.026, shroud_mat="chrome", led_mat="led_drl")
            for dx_d, dy_d in ((-0.038, 0.020), (0.038, 0.020), (-0.038, -0.020), (0.038, -0.020)):
                b.add(box(0.013, 0.013, 0.007), "led_drl", M(cx + dx_d, y_lamp + 0.01 + dy_d, cz + 0.008, 0, yaw), flat=True)
            _curved_lamp(xi, xo, y_lamp + 0.01, 0.068, z_rel=0.016, mat="glass", thick=0.005, target=g)

        elif lm == "vf_wing":
            _curved_lamp(xi, xo, y_lamp - 0.042, 0.056, z_rel=-0.004, mat="plastic_black", thick=0.020)
            for t_p in (0.30, 0.68):
                _add_projector(_lerp(xi, xo, t_p), y_lamp - 0.042, r_shroud=0.0185, shroud_mat="chrome", led_mat="led_drl")
            _curved_lamp(_lerp(xi, xo, 0.63), xo - sx * 0.004, y_lamp + 0.028, 0.022, z_rel=-0.010, mat="plastic_black", thick=0.030)
            _curved_lamp(_lerp(xi, xo, 0.65), xo, y_lamp + 0.028, 0.014, z_rel=0.008, mat="led_drl", thick=0.008)
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp - 0.042, 0.050, z_rel=0.016, mat="glass", thick=0.005, target=g)

        elif lm == "vf3_block":
            _curved_lamp(xi, xo, y_lamp + 0.018, 0.095, z_rel=-0.004, mat="plastic_black", thick=0.020)
            for t_p in (0.30, 0.68):
                _add_projector(_lerp(xi, xo, t_p), y_lamp + 0.030, r_shroud=0.019, shroud_mat="chrome", led_mat="glass_lamp")
            _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.92), y_lamp - 0.010, 0.014, z_rel=0.007, mat="led_drl", thick=0.007)
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp + 0.018, 0.086, z_rel=0.016, mat="glass", thick=0.005, target=g)

        elif lm == "split_drl":
            _curved_lamp(xi, xo, y_lamp + 0.048, 0.024, z_rel=0.004, mat="plastic_black", thick=0.014)
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp + 0.048, 0.015, z_rel=0.010, mat="led_drl", thick=0.008)
            _curved_lamp(_lerp(xi, xo, 0.16), _lerp(xi, xo, 0.88), y_lamp - 0.088, 0.088, z_rel=-0.004, mat="plastic_black", thick=0.022)
            for dy_p in (-0.066, -0.110):
                _add_projector(_lerp(xi, xo, 0.52), y_lamp + dy_p, r_shroud=0.0195, shroud_mat="chrome", led_mat="led_drl")
            _curved_lamp(_lerp(xi, xo, 0.18), _lerp(xi, xo, 0.86), y_lamp - 0.088, 0.080, z_rel=0.016, mat="glass", thick=0.005, target=g)

        elif lm == "c_clamp":
            _curved_lamp(xi, xo, y_lamp, 0.120, z_rel=-0.004, mat="plastic_black", thick=0.022)
            for dy_p in (0.024, -0.024):
                _add_projector(_lerp(xi, xo, 0.44), y_lamp + dy_p, r_shroud=0.019, shroud_mat="chrome", led_mat="led_drl")
            zo = _nose_z_at_x(lay, xo - sx * 0.01) + 0.008
            zi = _nose_z_at_x(lay, xi + sx * 0.04) + 0.009
            b.add(sweep([(xi + sx * 0.04, y_lamp + 0.056, zi), (xo - sx * 0.012, y_lamp + 0.056, zo), (xo - sx * 0.012, y_lamp - 0.056, zo), (xi + sx * 0.04, y_lamp - 0.056, zi)], 0.007, 6), "led_drl")
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp, 0.112, z_rel=0.017, mat="glass", thick=0.005, target=g)

        elif lm == "fang_drl":
            _curved_lamp(xi, xo, y_lamp + 0.02, 0.064, z_rel=-0.004, mat="plastic_black", thick=0.020)
            for t_p in (0.28, 0.56, 0.80):
                _add_projector(_lerp(xi, xo, t_p), y_lamp + 0.02, r_shroud=0.015, shroud_mat="chrome_dark", led_mat="led_drl")
            _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.92), y_lamp + 0.040, 0.011, z_rel=0.008, mat="led_drl", thick=0.007)
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp + 0.02, 0.058, z_rel=0.016, mat="glass", thick=0.005, target=g)
            b.add(sweep([(xo - sx * 0.04, y_lamp + 0.01, _nose_z_at_x(lay, xo - sx * 0.04) + 0.014), (xo - sx * 0.03, y_lamp - 0.16, _nose_z_at_x(lay, xo - sx * 0.03) + 0.016)], 0.008, 6), "led_drl")

        elif lm == "tri_bar":
            # Mustang shark-nose continuous hood brow lip over recessed tri-bar headlamp pod
            _curved_lamp(xi, xo, y_lamp, 0.066, z_rel=-0.010, mat="plastic_black", thick=0.020)
            _add_projector(_lerp(xi, xo, 0.22), y_lamp, r_shroud=0.017, shroud_mat="chrome_dark", led_mat="led_drl", z_off=-0.006)
            for k in range(3):
                px = _lerp(xi, xo, 0.40 + k * 0.20)
                b.add(box(0.015, 0.044, 0.010), "led_drl", M(px, y_lamp, _nose_z_at_x(lay, px) + 0.002, 0, _nose_yaw_at_x(lay, px), -sx * 0.25), flat=True)
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp, 0.060, z_rel=0.010, mat="glass", thick=0.005, target=g)
            xs_brow = [_lerp(xi, xo, k / 3.0) for k in range(4)]
            b.add(solid_loft([
                [(x, y_lamp + 0.036, _nose_z_at_x(lay, x) + 0.004) for x in xs_brow],
                [(x, lay["y_nose"] - 0.004, _nose_z_at_x(lay, x) - 0.032) for x in xs_brow],
            ], thick=0.014), "paint", tint=1)

        elif lm == "pixel_rect":
            _curved_lamp(xi, xo, y_lamp, 0.072, z_rel=-0.004, mat="plastic_black", thick=0.020)
            for k in (-0.062, 0.062):
                px = cx + sx * k
                pyaw = _nose_yaw_at_x(lay, px)
                pz = _nose_z_at_x(lay, px)
                b.add(box(0.082, 0.046, 0.008), "chrome_dark", M(px, y_lamp, pz + 0.004, 0, pyaw), flat=True)
                b.add(box(0.068, 0.032, 0.009), "led_drl", M(px, y_lamp, pz + 0.007, 0, pyaw), flat=True)
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp, 0.064, z_rel=0.016, mat="glass", thick=0.005, target=g)

        elif lm == "z_drl":
            _curved_lamp(xi, xo, y_lamp, 0.062, z_rel=-0.004, mat="plastic_black", thick=0.020)
            for t_p in (0.34, 0.66):
                _add_projector(_lerp(xi, xo, t_p), y_lamp + 0.008, r_shroud=0.015, shroud_mat="chrome", led_mat="led_drl")
            xm_z = _lerp(xi, xo, 0.65)
            b.add(sweep([
                (xi, y_lamp - 0.022, _nose_z_at_x(lay, xi) + 0.007),
                (xm_z, y_lamp - 0.026, _nose_z_at_x(lay, xm_z) + 0.007),
                (xo, y_lamp + 0.020, _nose_z_at_x(lay, xo) + 0.005),
                (xo - sx * 0.04, y_lamp + 0.042, _nose_z_at_x(lay, xo - sx * 0.04) + 0.004),
            ], 0.006, 5), "led_drl")
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp, 0.056, z_rel=0.016, mat="glass", thick=0.005, target=g)

        elif lm == "boomerang":
            _curved_lamp(xi, xo, y_lamp, 0.080, z_rel=-0.004, mat="plastic_black", thick=0.020)
            for t_p in (0.34, 0.60):
                _add_projector(_lerp(xi, xo, t_p), y_lamp, r_shroud=0.017, shroud_mat="chrome", led_mat="led_drl")
            b.add(sweep([
                (xo - sx * 0.02, y_lamp + 0.048, _nose_z_at_x(lay, xo - sx * 0.02) + 0.007),
                (xi + sx * 0.03, y_lamp, _nose_z_at_x(lay, xi + sx * 0.03) + 0.009),
                (xo - sx * 0.02, y_lamp - 0.048, _nose_z_at_x(lay, xo - sx * 0.02) + 0.007),
            ], 0.007, 5), "led_drl")
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp, 0.072, z_rel=0.016, mat="glass", thick=0.005, target=g)

        elif lm == "param_drl":
            _curved_lamp(_lerp(xi, xo, 0.35), xo, y_lamp - 0.075, 0.072, z_rel=-0.004, mat="plastic_black", thick=0.020)
            _add_projector(_lerp(xi, xo, 0.65), y_lamp - 0.075, r_shroud=0.020, shroud_mat="chrome_dark", led_mat="led_drl")
            _curved_lamp(_lerp(xi, xo, 0.38), _lerp(xi, xo, 0.94), y_lamp - 0.075, 0.064, z_rel=0.016, mat="glass", thick=0.005, target=g)
            for k in range(4):
                px = _lerp(xi, xo, 0.18 + k * 0.24)
                py = y_lamp + 0.018 + (k % 2) * 0.024
                b.add(box(0.044, 0.022, 0.014), "led_drl", M(px, py, _nose_z_at_x(lay, px) + 0.016, 0, _nose_yaw_at_x(lay, px), sx * 0.32), flat=True)

        elif lm == "lightbar_drl":
            _curved_lamp(xi, xo, y_lamp - 0.036, 0.066, z_rel=-0.004, mat="plastic_black", thick=0.020)
            for t_p in (0.32, 0.68):
                _add_projector(_lerp(xi, xo, t_p), y_lamp - 0.036, r_shroud=0.018, shroud_mat="chrome", led_mat="led_drl")
            _curved_lamp(xi, xo, y_lamp + 0.040, 0.018, z_rel=0.008, mat="led_drl", thick=0.009)
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp - 0.036, 0.058, z_rel=0.016, mat="glass", thick=0.005, target=g)

        else:
            hh = 0.076 if lm == "rect" else 0.058 if lm == "angular" else 0.054
            _curved_lamp(xi, xo, y_lamp, hh + 0.020, z_rel=-0.004, mat="plastic_black", thick=0.022)
            # Dual/single recessed internal projector LED optics inside dark bucket
            r_p = _clamp(hh * 0.34, 0.016, 0.022)
            _add_projector(_lerp(xi, xo, 0.34), y_lamp, r_shroud=r_p, shroud_mat="chrome", led_mat="led_drl")
            _add_projector(_lerp(xi, xo, 0.66), y_lamp, r_shroud=r_p * 0.92, shroud_mat="alu", led_mat="glass_lamp")
            if gr in ("bmw_kidney", "bmw_tall_kidney"):
                for k in (-0.055, 0.055):
                    px = cx + sx * k
                    pz = _nose_z_at_x(lay, px) + 0.008
                    b.add(sweep([(px - 0.024, y_lamp + 0.014, pz), (px - 0.024, y_lamp - 0.018, pz), (px + 0.024, y_lamp - 0.018, pz), (px + 0.024, y_lamp + 0.014, pz)], 0.0045, 5), "led_drl")
            elif gr in ("merc_star", "merc_classic", "panamericana", "maybach_vert"):
                _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.90), y_lamp + hh * 0.34, 0.012, z_rel=0.008, mat="led_drl", thick=0.007)
            elif gr == "audi_single":
                for k in range(5):
                    px = _lerp(xi, xo, 0.16 + k * 0.17)
                    b.add(box(0.022, 0.010, 0.008), "led_drl", M(px, y_lamp + hh * 0.32, _nose_z_at_x(lay, px) + 0.008, 0, _nose_yaw_at_x(lay, px)), flat=True)
                _curved_lamp(_lerp(xi, xo, 0.10), _lerp(xi, xo, 0.85), y_lamp - hh * 0.32, 0.010, z_rel=0.008, mat="led_drl", thick=0.007)
            elif gr == "lambo_y":
                xm = _lerp(xi, xo, 0.45)
                b.add(sweep([(xi, y_lamp, _nose_z_at_x(lay, xi) + 0.008), (xm, y_lamp, _nose_z_at_x(lay, xm) + 0.008), (xo, y_lamp + 0.024, _nose_z_at_x(lay, xo) + 0.006)], 0.006, 5), "led_drl")
                b.add(sweep([(xm, y_lamp, _nose_z_at_x(lay, xm) + 0.008), (xo, y_lamp - 0.024, _nose_z_at_x(lay, xo) + 0.006)], 0.006, 5), "led_drl")
            elif gr == "ferrari_wide":
                b.add(sweep([(xi, y_lamp - 0.016, _nose_z_at_x(lay, xi) + 0.008), (xo, y_lamp + 0.012, _nose_z_at_x(lay, xo) + 0.007), (xo - sx * 0.04, y_lamp + 0.062, _nose_z_at_x(lay, xo - sx * 0.04) + 0.005)], 0.0065, 5), "led_drl")
            elif gr == "kodo":
                _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.90), y_lamp - hh * 0.30, 0.011, z_rel=0.008, mat="led_drl", thick=0.007)
            else:
                _curved_lamp(_lerp(xi, xo, 0.08), _lerp(xi, xo, 0.84), y_lamp + hh * 0.30, 0.011, z_rel=0.008, mat="led_drl", thick=0.007)
                _curved_lamp(_lerp(xi, xo, 0.84), xo, y_lamp, hh * 0.50, z_rel=0.006, mat="lens_amber", thick=0.008)
            _curved_lamp(_lerp(xi, xo, 0.04), _lerp(xi, xo, 0.96), y_lamp, hh + 0.012, z_rel=0.016, mat="glass", thick=0.005, target=g)

    if lm == "lightbar_drl":
        _curved_lamp(-W * 0.35, W * 0.35, y_lamp + 0.040, 0.016, z_rel=0.010, mat="led_drl", thick=0.010)


def _surface_frame(lay, sx, z, y):
    """Return `(pos_vec, rot_mat)` right-handed orthonormal frame aligned to exact outer flank normal (+X out)."""
    x_mid = _surface_x_at(lay, z, y)
    dx_dy = (_surface_x_at(lay, z, y + 0.030) - _surface_x_at(lay, z, y - 0.030)) / 0.060
    dx_dz = (_surface_x_at(lay, z + 0.035, y) - _surface_x_at(lay, z - 0.035, y)) / 0.070
    n_out = Vector((sx, -dx_dy, -dx_dz)).normalized()
    t_up = (Vector((0.0, 1.0, 0.0)) - n_out * n_out.y).normalized()
    t_fwd = n_out.cross(t_up).normalized()
    m = Matrix((
        (n_out.x, t_up.x, t_fwd.x, sx * x_mid),
        (n_out.y, t_up.y, t_fwd.y, y),
        (n_out.z, t_up.z, t_fwd.z, z),
        (0.0, 0.0, 0.0, 1.0),
    ))
    return x_mid, m


def _ws_surface_fn(lay):
    """Return `(surf_pt(x, u_w), out_normal(x), x_half_bot, x_half_top, ws_len)` matching windshield glass loft."""
    zc = lay["z_cowl"]
    zwt = lay["z_ws_top"]
    y_cowl = _belt_y_at(lay, zc)
    yc_top = _roof_y_at(lay, zwt)
    xc_bot = _side_section_x(lay, zc)[4] - 0.016
    xc_top = _roof_x_at(lay, zwt)
    rb = lay["roof_band"]
    if rb > 0.0:
        u_w_max = _clamp(1.0 - rb / max(0.28, yc_top - y_cowl), 0.50, 0.90)
        z_t = _lerp(zc, zwt, u_w_max)
        y_t = _lerp(y_cowl, yc_top, u_w_max) - 0.004
        x_t = _lerp(xc_bot, xc_top, u_w_max)
    else:
        z_t = zwt
        y_t = yc_top - 0.006
        x_t = xc_top
    xb = max(0.20, xc_bot - 0.05)
    xt = max(0.18, x_t - 0.05)
    dz_ws = max(0.08, zc - z_t)
    dy_ws = max(0.08, y_t - y_cowl)
    ws_len = sqrt(dz_ws * dz_ws + dy_ws * dy_ws)

    def _pt(x, u_w):
        xu = _lerp(xb, xt, u_w)
        ax_f = _clamp(abs(x) / max(0.18, xu), 0.0, 1.0)
        arch = 1.0 - ax_f * ax_f
        y0 = y_cowl + 0.012 + 0.014 * arch
        z0 = zc + 0.012 * arch
        y1 = y_t + 0.018 * arch
        z1 = z_t + 0.025 * arch
        return Vector((x, _lerp(y0, y1, u_w), _lerp(z0, z1, u_w)))

    def _nrm(x):
        p0 = _pt(x, 0.0)
        p1 = _pt(x, 1.0)
        d = p1 - p0
        return Vector((0.0, -d.z, d.y)).normalized()

    return _pt, _nrm, xb, xt, ws_len


def _build_windshield_cowl(b, lay):
    """Build recessed curved windshield cowl tray, blackout frit band, and sculpted dual front wiper arms/blades."""
    zc = lay["z_cowl"]
    z_front = lay["L"] * 0.50 - lay["nose_sweep"]
    hood_cowl_gap = min(0.026, max(0.012, (z_front - zc) * 0.14))
    y_cowl = _belt_y_at(lay, zc)
    xc_bot = _side_section_x(lay, zc)[4] - 0.020
    hw_c = max(0.28, xc_bot - 0.036)
    xs_c = [-hw_c, -hw_c * 0.5, 0.0, hw_c * 0.5, hw_c]

    def _cowl_y(x):
        return y_cowl + 0.012 * (1.0 - (abs(x) / max(0.2, hw_c)) ** 2)

    def _cowl_z(x):
        return zc + 0.010 * (1.0 - (abs(x) / max(0.2, hw_c)) ** 2)

    # Watertight matte-black cowl plenum tray tucked cleanly under hood rear lip back to windshield base
    z_tray_f = hood_cowl_gap + 0.024
    b.add(solid_loft([
        [(x, _cowl_y(x) - 0.004, _cowl_z(x) - 0.014) for x in xs_c],
        [(x, _cowl_y(x) - 0.005, _cowl_z(x) + 0.014) for x in xs_c],
        [(x, _cowl_y(x) - 0.001, _cowl_z(x) + z_tray_f) for x in xs_c],
    ], thick=0.012), "plastic_black")
    b.add(solid_loft([
        [(x * 0.88, _cowl_y(x * 0.88) + 0.001, _cowl_z(x * 0.88) + 0.004) for x in xs_c],
        [(x * 0.88, _cowl_y(x * 0.88) + 0.001, _cowl_z(x * 0.88) + min(0.024, hood_cowl_gap + 0.006)) for x in xs_c],
    ], thick=0.005), "#0c0e12")

    # Transverse slotted cowl air-intake grille louvers clearly visible behind hood trailing edge
    for side in (1, -1):
        for k in range(5):
            rx = side * _lerp(hw_c * 0.14, hw_c * 0.78, k / 4.0)
            ry = _cowl_y(rx) + 0.003
            rz = _cowl_z(rx) + hood_cowl_gap * 0.45
            b.add(box(0.008, 0.006, max(0.014, hood_cowl_gap * 0.72)), "steel_dark", M(rx, ry, rz), flat=True)

    # Lower windshield cowl blackout ceramic frit band (just behind glass) + bottom rubber cowl seal lip
    ws_pt, ws_nrm, xb_ws, xt_ws, ws_len = _ws_surface_fn(lay)
    u_frit = _clamp(0.088 / max(0.25, ws_len), 0.07, 0.16)
    frit_rows = []
    for u_f in (0.0, u_frit * 0.5, u_frit):
        xw_u = _lerp(xb_ws, xt_ws, u_f) - 0.004
        row = []
        for fx in (-1.0, -0.5, 0.0, 0.5, 1.0):
            px = xw_u * fx
            row.append(tuple(ws_pt(px, u_f) - ws_nrm(px) * 0.0058))
        frit_rows.append(row)
    b.add(solid_loft(frit_rows, thick=0.004), "#0b0d10")

    seal_pts = [tuple(ws_pt(xb_ws * fx * 0.96, 0.003) + ws_nrm(xb_ws * fx * 0.96) * 0.0045) for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
    b.add(sweep(seal_pts, 0.0050, 5), "rubber")

    # Sculpted dual front windshield wiper pivot caps + articulated arms + curved aero squeegee blades
    arm_mat = "chrome" if (lay["prof"]["is_vintage"] and lay["st"].get("chrome_bumper")) else "steel_dark"
    wiper_specs = (
        # (x_pivot, x_blade_0, x_blade_1, u_0, u_1) — staggered tandem park on blackout frit band
        (hw_c * 0.04, hw_c * 0.10, hw_c * 0.78, 0.058, 0.094),
        (-hw_c * 0.66, -hw_c * 0.56, hw_c * 0.04, 0.032, 0.052),
    )
    for x_piv, x_b0, x_b1, u0_b, u1_b in wiper_specs:
        x_piv = _clamp(x_piv, -hw_c + 0.05, hw_c - 0.05)
        x_b0 = _clamp(x_b0, -xb_ws + 0.03, xb_ws - 0.03)
        x_b1 = _clamp(x_b1, -xb_ws + 0.03, xb_ws - 0.03)
        if x_b1 - x_b0 < 0.12:
            continue
        p_piv = Vector((x_piv, _cowl_y(x_piv) + 0.004, _cowl_z(x_piv) + 0.004))
        b.add(cyl(0.011, 0.012, 0.013, 10), "plastic_black", M(*p_piv))
        b.add(cyl(0.005, 0.005, 0.016, 8), arm_mat, M(*p_piv))

        # Sculpted tapered wiper arm rising over cowl lip onto lower windshield blade saddle
        x_sad = _lerp(x_b0, x_b1, 0.44)
        u_sad = _lerp(u0_b, u1_b, 0.44)
        n_sad = ws_nrm(x_sad)
        p_knuck = ws_pt(x_b0, u0_b) + ws_nrm(x_b0) * 0.013
        p_sad = ws_pt(x_sad, u_sad) + n_sad * 0.0115
        b.add(sweep([tuple(p_piv + Vector((0, 0.005, 0))), tuple(p_knuck), tuple(p_sad)], 0.0048, 6), arm_mat)
        b.add(hs_bevel(box(0.024, 0.010, 0.012), 0.002, 1), "plastic_black", M(*p_sad))

        # Curved rubber squeegee blade + matte aero spoiler spine lying flush just above glass frit band
        blade_pts = []
        spine_pts = []
        for k in range(5):
            tk = k / 4.0
            bx = _lerp(x_b0, x_b1, tk)
            bu = _lerp(u0_b, u1_b, tk) + 0.006 * sin(tk * pi)
            bn = ws_nrm(bx)
            bp = ws_pt(bx, bu)
            blade_pts.append(tuple(bp + bn * 0.0068))
            if 0.14 <= tk <= 0.86:
                spine_pts.append(tuple(bp + bn * 0.0102))
        b.add(sweep(blade_pts, 0.0052, 6), "rubber")
        if len(spine_pts) >= 2:
            b.add(sweep(spine_pts, 0.0038, 5), "plastic_black")
        for end_pt in (blade_pts[0], blade_pts[-1]):
            b.add(box(0.014, 0.010, 0.010), "plastic_black", M(*end_pt), flat=True)


def _pick_fuel_or_ev_flap(lay):
    """Select rear-quarter (preferred) fuel-filler / EV charge-port `(zone, sx, z_fl, y_fl)`."""
    L, zf, zr, ar, rw = lay["L"], lay["zf"], lay["zr"], lay["ar"], lay["rw"]
    z_front = L * 0.50 - lay["nose_sweep"]
    z_rear = lay["z_rear"]
    is_ev = lay["is_ev"]
    brand = lay["brand"]

    # Left rear quarter (+X) for VinFast EVs & Japanese brands; right rear quarter (-X) for Euro/US/KR ICE
    is_left_side = bool(is_ev or brand in ("VinFast", "Toyota", "Mazda", "Honda", "Mitsubishi", "Subaru", "Nissan", "Suzuki", "Isuzu", "Lexus"))
    sx_r = +1 if is_left_side else -1

    cands = []
    # Prefer clean rear-quarter panel behind rear wheel arch, then ahead of rear wheel arch (2-door / VF3 / coupes)
    zr_b = zr - ar - 0.095
    if z_rear + 0.14 < zr_b < lay["z_door_end"] - 0.06:
        cands.append(("r", sx_r, zr_b))
    zr_a = 0.5 * (lay["z_door_end"] - 0.06 + (zr + ar + 0.07))
    if zr + ar + 0.07 < zr_a < lay["z_door_end"] - 0.06:
        cands.append(("r", sx_r, zr_a))
    zr_ov = min(lay["z_door_end"] - 0.07, max(z_rear + 0.15, zr - ar * 0.85))
    if z_rear + 0.12 < zr_ov < lay["z_door_end"] - 0.05:
        cands.append(("r", sx_r, zr_ov))

    # Front fender fallback only if rear quarter has insufficient vertical band
    if is_ev:
        zf_b = 0.5 * (zf + lay["z_df1"] + 0.05)
        if lay["z_df1"] + 0.06 < zf_b < z_front - 0.18:
            cands.append(("f", +1, zf_b))

    for zone, sx, zc in cands:
        wz = zf if zone == "f" else zr
        yb = _belt_y_at(lay, zc)
        ya = max(_arch_y(lay, zc), (rw + ar + 0.048) if abs(zc - wz) < ar + 0.06 else 0.0)
        if yb - ya >= 0.115:
            return zone, sx, zc, _lerp(ya, yb, 0.58)
    zc = 0.5 * (lay["z_door_end"] - 0.04 + z_rear + 0.10)
    return "r", sx_r, zc, 0.5 * (_arch_y(lay, zc) + _belt_y_at(lay, zc))


def _build_fuel_or_ev_flap(b, lay, flap_spec=None):
    """Build flush recessed rounded-square rear-quarter fuel-filler / EV charge-port flap with pry finger-dimple."""
    _, sx, z_fl, y_fl = flap_spec or _pick_fuel_or_ev_flap(lay)
    is_ev = lay["is_ev"]
    x_mid, m_surf = _surface_frame(lay, sx, z_fl, y_fl)
    if lay["prof"]["is_corrugated"]:
        m_surf = m_surf @ M(0.005, 0.0, 0.0)

    fw = 0.108 if is_ev else 0.094
    fh = 0.086 if is_ev else 0.078
    # Keep strictly inside vehicle width W
    max_proud = max(0.0015, lay["W"] * 0.5 - 0.0015 - x_mid)
    u_lid = min(0.0046, max_proud)
    u_rim = min(0.0030, u_lid - 0.0012)

    def _rounded_rect_loft(w_z, h_y, u0, u1, corner_r):
        # rsec lies in XY plane along Z -> build in YZ by rotating (X->Z, Y->Y, Z->X)
        s0 = rsec(w_z, -h_y * 0.5, h_y * 0.5, u0, c=corner_r)
        s1 = rsec(w_z, -h_y * 0.5, h_y * 0.5, u1, c=corner_r)
        return loft([[(p[2], p[1], p[0]) for p in s0], [(p[2], p[1], p[0]) for p in s1]], caps=True)

    # Recessed dark rounded-square perimeter shutline outline
    b.add(_rounded_rect_loft(fw, fh, -0.0020, u_rim, 0.015), "#060709", m_surf)
    # Flush body-colored rounded-square flap lid inside dark shutline border
    b.add(_rounded_rect_loft(fw - 0.012, fh - 0.012, 0.0005, u_lid, 0.013), "paint", m_surf, tint=1)
    # Recessed pry finger-dimple on trailing edge of flap lid (local +Z = +fwd when sx=+1, -fwd when sx=-1)
    w_dimp = -sx * (fw * 0.30)
    b.add(_rounded_rect_loft(0.011, fh * 0.34, u_lid - 0.0012, u_lid + 0.0010, 0.0045), "#060709", m_surf @ M(0.0, 0.0, w_dimp))
    if is_ev:
        b.add(box(0.002, 0.016, 0.006), "plastic_blue", m_surf @ M(u_lid + 0.0002, fh * 0.22, sx * fw * 0.30), flat=True)


def _build_trunk_grab_and_camera(host, x_ctr, y_pos, z_pos, yaw=0.0):
    """Build recessed rear trunk/hatch release grip lip, twin license-plate lamp pods, and downward-angled backup camera."""
    m = M(x_ctr, y_pos, z_pos, 0.0, yaw, 0.0)
    # Overhanging release grip brow lip + recessed dark hand-pull notch & rubber touch-pad
    host.add(hs_bevel(box(0.168, 0.014, 0.024), 0.003, 2), "plastic_black", m @ M(0, 0.006, -0.006))
    host.add(box(0.132, 0.012, 0.016), "#07090d", m @ M(0, -0.003, -0.006), flat=True)
    host.add(hs_bevel(box(0.088, 0.007, 0.012), 0.002, 1), "rubber", m @ M(0, -0.006, -0.008))
    for lx_p in (-0.056, 0.056):
        lm_p = m @ M(lx_p, -0.006, -0.009, -0.40, 0.0, 0.0)
        host.add(hs_bevel(box(0.028, 0.010, 0.016), 0.002, 1), "plastic_black", lm_p)
        host.add(box(0.020, 0.007, 0.011), "glass_lamp", lm_p @ M(0, -0.003, -0.003), flat=True)
    # Compact beveled backup camera pod + miniature dark lens barrel
    host.add(hs_bevel(box(0.030, 0.018, 0.020), 0.003, 2), "plastic_black", m @ M(0.032, -0.005, -0.010))
    host.add(cyl(0.007, 0.007, 0.010, 8), "chrome_dark", m @ M(0.032, -0.008, -0.018, pi / 2 + 0.28, 0, 0))
    host.add(cyl(0.0045, 0.0045, 0.011, 8), "#101824", m @ M(0.032, -0.008, -0.019, pi / 2 + 0.28, 0, 0))


def _build_taillights(b, tp, tr_l, tr_r, lay, ap, y_tail):
    """Build rear taillights anchored cleanly on rear quarters, plus lightbars attached to moving hatches/doors."""
    W = lay["W"]
    st = lay["st"]
    tk = lay["trunk"]
    lm = st.get("lamps", "sharp")
    gr = st.get("grille", "")
    body = lay["body"]
    prof = lay["prof"]

    # Place fixed taillight clusters cleanly on the outer rear quarter corners outside the trunk aperture!
    lx_q = _lerp(ap["x_ap_belt"], ap["xd_q"], 0.52) if tk != "decklid" else W * 0.365
    if body == "pickup":
        lx_q = max(ap["x_ap_belt"] + 0.045, W * 0.43)

    for sx in (1, -1):
        cx = sx * lx_q
        cz = _tail_z_at_x(lay, cx) + 0.008
        yaw = _tail_yaw_at_x(lay, cx)
        if body == "pickup" or lm == "c_clamp":
            b.add(hs_bevel(box(0.084, 0.21, 0.038), 0.008, 2), "lens_red", M(cx, y_tail, cz, 0, yaw))
            b.add(box(0.056, 0.044, 0.016), "glass_lamp", M(cx, y_tail - 0.04, cz - 0.010, 0, yaw), flat=True)
        elif lm == "tri_bar":
            for k in range(3):
                b.add(box(0.034, 0.10, 0.026), "lens_red", M(sx * (lx_q - 0.04 + k * 0.04), y_tail, cz - 0.004, 0, yaw), flat=True)
        elif lm == "fang_drl":
            # Peugeot 3-claw diagonal red taillight bars
            b.add(hs_bevel(box(0.18, 0.080, 0.032), 0.006, 2), "plastic_black", M(cx, y_tail, cz + 0.002, 0, yaw))
            for k in (-1, 0, 1):
                b.add(box(0.020, 0.062, 0.016), "lens_red", M(cx + k * 0.042, y_tail, cz - 0.010, 0, yaw, sx * 0.24), flat=True)
        elif gr == "ferrari_wide":
            # Ferrari twin circular taillights per side
            for k in (-0.065, 0.045):
                b.add(cyl(0.044, 0.044, 0.024, 14), "lens_red", M(cx + sx * k, y_tail, cz - 0.004, pi / 2, yaw, 0))
        elif gr == "kodo":
            # Mazda dual ring red taillights
            b.add(hs_bevel(box(0.19, 0.072, 0.030), 0.006, 2), "plastic_black", M(cx, y_tail, cz + 0.002, 0, yaw))
            for k in (-0.045, 0.045):
                b.add(cyl(0.026, 0.026, 0.018, 12), "lens_red", M(cx + sx * k, y_tail, cz - 0.008, pi / 2, yaw, 0))
        elif lm == "pixel_rect":
            b.add(hs_bevel(box(0.19, 0.070, 0.028), 0.006, 2), "plastic_black", M(cx, y_tail, cz + 0.002, 0, yaw))
            for k in (-0.044, 0.044):
                b.add(box(0.056, 0.040, 0.016), "lens_red", M(cx + sx * k, y_tail, cz - 0.008, 0, yaw), flat=True)
        else:
            tw_box = 0.16 if tk != "decklid" else 0.21
            b.add(hs_bevel(box(tw_box, 0.082, 0.034), 0.008, 2), "lens_red", M(cx, y_tail, cz, 0, yaw))
            b.add(box(tw_box * 0.48, 0.018, 0.016), "glass_lamp", M(cx - sx * 0.015, y_tail, cz - 0.008, 0, yaw), flat=True)
            b.add(box(0.042, 0.026, 0.018), "lens_amber", M(cx + sx * 0.042, y_tail - 0.018, cz + 0.004, 0, yaw * 1.2), flat=True)
        # Lower rear bumper reflector (flush-mounted to actual rear valance/bumper contour on tucked sports/exotics)
        is_exotic_ref = bool(prof["is_911"] or body == "supercar")
        is_tuck_ref = lay["id"] in ("car_merc_amg_gt", "car_ford_mustang", "car_chevy_camaro", "car_audi_a7")
        if is_exotic_ref or is_tuck_ref:
            xr1_ref = _side_section_x(lay, lay["z_rear"])[1]
            rx_ref = sx * min(W * 0.31, max(0.24, xr1_ref - 0.068))
            ryaw_ref = _tail_yaw_at_x(lay, rx_ref)
            z_v_lo = 0.132 if prof["is_911"] else (0.100 if body == "supercar" else 0.046)
            z_v_hi = 0.092 if prof["is_911"] else (0.068 if body == "supercar" else 0.024)
            y_ref = lay["h0"] + 0.104
            z_val = _lerp(z_v_lo, z_v_hi, _clamp((y_ref - (lay["h0"] + 0.036)) / 0.076, 0.0, 1.0))
            z_ref_c = _tail_z_at_x(lay, rx_ref) + z_val
            b.add(hs_bevel(box(0.108, 0.028, 0.024), 0.003, 1), "plastic_black", M(rx_ref, y_ref, z_ref_c - 0.008, 0, ryaw_ref))
            b.add(box(0.096, 0.020, 0.018), "lens_red", M(rx_ref, y_ref, z_ref_c - 0.014, 0, ryaw_ref), flat=True)
        else:
            rx_ref = sx * W * 0.31
            b.add(box(0.10, 0.022, 0.016), "lens_red", M(rx_ref, lay["h0"] + 0.11, _tail_z_at_x(lay, rx_ref) - 0.006, 0, yaw), flat=True)

    # Full-width rear lightbars & VinFast rear V-wing lightbar (curved along tail contour, attached to moving hatch/door)
    if gr == "vf_v" and prof["lightbar_rear"]:
        if tk == "barn" and tr_l is not None and tr_r is not None:
            # Split V-wing cleanly across left/right barn doors on EC Van
            for sx, door_p in ((1, tr_l), (-1, tr_r)):
                x_e = sx * (ap["x_ap_belt"] - 0.02)
                door_p.add(sweep([(sx * 0.010, y_tail - 0.028, _tail_z_at_x(lay, 0.0) - 0.008), (x_e, y_tail + 0.012, _tail_z_at_x(lay, x_e) - 0.004)], 0.011, 6), "lens_red")
        else:
            host = tp if (tp is not None and tk in ("hatch", "side_swing")) else b
            if prof["is_vf3"]:
                xh_g = ap["x_ap_belt"] * 0.94
                xs_g = [xh_g * (-1.0 + 0.5 * k) for k in range(5)]
                host.add(solid_loft([
                    [(px, y_tail - 0.034, _tail_z_at_x(lay, px) - 0.002) for px in xs_g],
                    [(px, y_tail + 0.034, _tail_z_at_x(lay, px) - 0.002) for px in xs_g],
                ], thick=0.014), "plastic_black")
            for sx in (1, -1):
                x_e = sx * (ap["x_ap_belt"] - 0.02)
                x_m = sx * (ap["x_ap_belt"] - 0.02) * 0.5
                host.add(sweep([
                    (sx * 0.022, y_tail - 0.026, _tail_z_at_x(lay, sx * 0.022) - 0.012),
                    (x_m, y_tail - 0.010, _tail_z_at_x(lay, x_m) - 0.009),
                    (x_e, y_tail + 0.012, _tail_z_at_x(lay, x_e) - 0.006),
                ], 0.011, 6), "lens_red")
            _add_brand_emblem(host, "VinFast", 0.0, y_tail - 0.016, _tail_z_at_x(lay, 0.0) - 0.015, rear=True, scale=0.95)
    elif prof["is_911"]:
        # Porsche 911 full-width sculpted 3D recessed rear LED lightbar housing flush inside rear corners
        bar_hw = min(ap["xd_q"] - 0.022, W * 0.37)
        xs_lb = [bar_hw * (-1.0 + 0.25 * k) for k in range(9)]
        b.add(solid_loft([
            [(px, y_tail - 0.024, _tail_z_at_x(lay, px) - 0.002) for px in xs_lb],
            [(px, y_tail + 0.024, _tail_z_at_x(lay, px) - 0.002) for px in xs_lb],
        ], thick=0.016), "plastic_black")
        b.add(solid_loft([
            [(px, y_tail - 0.009, _tail_z_at_x(lay, px) - 0.012) for px in xs_lb],
            [(px, y_tail + 0.009, _tail_z_at_x(lay, px) - 0.012) for px in xs_lb],
        ], thick=0.012), "lens_red")
    elif prof["lightbar_rear"]:
        host = tp if (tp is not None and tk in ("hatch", "side_swing")) else b
        bar_hw = ap["x_ap_belt"] * 0.94 if tk in ("hatch", "side_swing") else W * 0.34
        xs_lb = [bar_hw * (-1.0 + 0.5 * k) for k in range(5)]
        host.add(solid_loft([
            [(px, y_tail - 0.012, _tail_z_at_x(lay, px) - 0.006) for px in xs_lb],
            [(px, y_tail + 0.012, _tail_z_at_x(lay, px) - 0.006) for px in xs_lb],
        ], thick=0.012), "lens_red")

    # Chrome exhaust tips (STRICTLY omitted on ALL EVs: VinFast EVs, Ioniq5/6, EV6/EV9, BYD, BMW i3/i4/iX, Taycan, EQ!)
    if not lay["is_ev"]:
        if prof["is_911"]:
            # Porsche 911 coupled twin round quad exhaust tips framed inside rear diffuser bay
            exs = (-W * 0.215, -W * 0.148, W * 0.148, W * 0.215)
        elif st.get("quad_exhaust") or body == "supercar":
            exs = (-W * 0.245, -W * 0.175, W * 0.175, W * 0.245)
        elif prof["rear_diffuser"] or (body in ("suv", "coupe", "sedan") and W >= 1.78) or lay["id"] in ("car_mazda_3", "car_honda_civic", "car_kia_k3", "car_kia_k5"):
            exs = (-W * 0.26, W * 0.26)
        else:
            exs = (-W * 0.26,)
        is_exotic_ex = bool(prof["is_911"] or body == "supercar")
        is_tuck_fb = lay["id"] in ("car_merc_amg_gt", "car_ford_mustang", "car_chevy_camaro", "car_audi_a7")
        z_v_lo = 0.132 if prof["is_911"] else (0.100 if body == "supercar" else (0.046 if is_tuck_fb else 0.008))
        z_v_hi = 0.092 if prof["is_911"] else (0.068 if body == "supercar" else (0.024 if is_tuck_fb else 0.002))
        z_v_mid = 0.5 * (z_v_lo + z_v_hi)
        ex_y = lay["h0"] + (0.074 if is_exotic_ex else 0.066)
        ex_r = 0.029 if prof["is_911"] else (0.032 if (body == "supercar" or prof["rear_diffuser"]) else 0.026)
        # Position pipe sleeve so rolled chrome rim protrudes cleanly ~20mm proud of diffuser backing, with deep dark inner bore
        ex_z_off = (0.004 if (st.get("chrome_bumper") or body == "pickup") else z_v_mid) + 0.016
        for ex in exs:
            ez = _tail_z_at_x(lay, ex) + ex_z_off
            eyaw = _tail_yaw_at_x(lay, ex) * 0.35
            pm_ex = M(ex, ex_y, ez, pi / 2, eyaw, 0)
            if not st.get("chrome_bumper") and body != "pickup":
                b.add(cyl(ex_r * 1.24, ex_r * 1.20, 0.038, 18), "#07080b", pm_ex @ M(0, 0.012, 0))
            b.add(_revolve_ring_y([
                (ex_r, 0.042),
                (ex_r, -0.046),
                (ex_r * 0.91, -0.050),
                (ex_r * 0.78, -0.048),
                (ex_r * 0.75, -0.012),
                (ex_r * 0.88, -0.012),
            ], 18), "chrome", pm_ex)
            # Deep dark recessed inner soot bore (recessed 20mm inside rolled chrome pipe lip)
            b.add(cyl(ex_r * 0.765, ex_r * 0.765, 0.024, 16), "#030406", pm_ex @ M(0, -0.018, 0))


# ---------------------------------------------------------------------------
# Body Shell, Curved Front/Rear Fascias, Greenhouse & Hollow Trunk/Bed/Engine
# ---------------------------------------------------------------------------

def _build_arch_flare_ribbon(b, lay, sx, wz, w_rad=0.030, flare_out=0.014, mat="plastic_black", tint=0):
    """Build smooth 23-station stamped wheel-arch flare lip hugging exact surface_x(z, y) and tapering cleanly to sills/shutlines."""
    ar = lay["ar"]
    rw = lay["rw"]
    h0 = lay["h0"]
    x_cap = lay["W"] * 0.5 - 0.001
    is_front = wz > 0.0
    secs = []
    n_arc = 23
    y_floor_arch = max(h0 + 0.024, lay["y_door0"] + 0.004)
    for k in range(n_arc):
        a = 0.06 + (pi - 0.12) * k / (n_arc - 1)
        yy = max(y_floor_arch, rw + sin(a) * ar)
        zz = wz + cos(a) * ar
        # Smoothly taper flare projection to 0 at lower sill ends & near door shutline so zero lip overhangs the rocker!
        end_t = _smoothstep(_clamp(sin(a) / 0.44, 0.0, 1.0))
        shut_t = 1.0
        if is_front and zz < lay["z_df1"] + 0.044:
            shut_t = _smoothstep(_clamp((zz - (lay["z_df1"] + 0.003)) / 0.041, 0.0, 1.0))
        elif (not is_front) and zz > lay["z_door_end"] - 0.044:
            shut_t = _smoothstep(_clamp(((lay["z_door_end"] - 0.003) - zz) / 0.041, 0.0, 1.0))
        x_skin = _surface_x_at(lay, zz, min(_belt_y_at(lay, zz) - 0.01, yy + w_rad * 0.4))
        eff_flare = flare_out * end_t * (0.10 + 0.90 * shut_t)
        x_in = sx * (x_skin - 0.012)
        x_mid = sx * min(x_cap, x_skin + eff_flare * 0.68)
        x_out = sx * min(x_cap, x_skin + eff_flare)
        w_eff = w_rad * (0.62 + 0.38 * end_t)
        ny = sin(a) * w_eff
        nz = cos(a) * w_eff
        # 6-point smoothly rounded lip section (keeps edge angles gentle for continuous rolling highlights)
        secs.append([
            (x_in, yy - ny * 0.16, zz - nz * 0.16),
            (x_mid, yy - ny * 0.08, zz - nz * 0.08),
            (x_out, yy + ny * 0.22, zz + nz * 0.22),
            (x_out, yy + ny * 0.72, zz + nz * 0.72),
            (x_mid, yy + ny * 0.96, zz + nz * 0.96),
            (x_in, yy + ny * 1.08, zz + nz * 1.08),
        ])
    b.add(loft(secs, caps=True), mat, tint=tint)


def _build_g_wagon_flare(b, lay, sx, wz):
    """Build bold G63 AMG box-section wheel-arch fender flares with crisp 45-deg beveled outer shoulder edge."""
    ar = lay["ar"]
    rw = lay["rw"]
    h0 = lay["h0"]
    x_cap = lay["W"] * 0.5 - 0.002
    is_front = wz > 0.0
    w_rad = 0.068
    flare_out = 0.048
    secs = []
    n_arc = 23
    y_floor_arch = max(h0 + 0.020, lay["y_door0"] - 0.012)
    for k in range(n_arc):
        a = 0.03 + (pi - 0.06) * k / (n_arc - 1)
        yy = max(y_floor_arch, rw + sin(a) * ar)
        zz = wz + cos(a) * ar
        end_t = _smoothstep(_clamp(sin(a) / 0.24, 0.0, 1.0))
        shut_t = 1.0
        if is_front and zz < lay["z_df1"] + 0.044:
            shut_t = _smoothstep(_clamp((zz - (lay["z_df1"] + 0.002)) / 0.042, 0.0, 1.0))
        elif (not is_front) and zz > lay["z_door_end"] - 0.044:
            shut_t = _smoothstep(_clamp(((lay["z_door_end"] - 0.002) - zz) / 0.042, 0.0, 1.0))
        x_skin = _surface_x_at(lay, zz, min(_belt_y_at(lay, zz) - 0.01, yy + w_rad * 0.4))
        eff_flare = flare_out * (0.42 + 0.58 * end_t) * (0.12 + 0.88 * shut_t)
        x_in = sx * (x_skin - 0.014)
        x_body = sx * (x_skin + 0.002)
        x_bev = sx * min(x_cap - 0.011, x_skin + eff_flare * 0.74)
        x_out = sx * min(x_cap, x_skin + eff_flare)
        x_lip = sx * min(x_cap - 0.007, x_skin + eff_flare * 0.84)
        w_eff = w_rad * (0.76 + 0.24 * end_t)
        ny = sin(a) * w_eff
        nz = cos(a) * w_eff
        secs.append([
            (x_in, yy, zz),
            (x_body, yy + ny * 1.00, zz + nz * 1.00),
            (x_bev, yy + ny * 0.90, zz + nz * 0.90),
            (x_out, yy + ny * 0.70, zz + nz * 0.70),
            (x_out, yy + ny * 0.20, zz + nz * 0.20),
            (x_lip, yy + ny * 0.04, zz + nz * 0.04),
            (x_in, yy - ny * 0.04, zz - nz * 0.04),
        ])
    b.add(loft(secs, caps=True), "plastic_black")


def _add_corrugated_ribs(b, lay, z0, z1, y0, y1, sx, mat="paint", tint=1):
    """Add authentic Citroën / La Dalat stamped corrugated vertical/horizontal body ribs."""
    n_ribs = max(3, int((z1 - z0) / 0.13))
    for k in range(n_ribs):
        zz = _lerp(z0 + 0.05, z1 - 0.05, k / max(1, n_ribs - 1))
        yb = max(y0 + 0.04, _arch_y(lay, zz) + 0.026)
        yt = y1 - 0.04
        if yt - yb < 0.06:
            continue
        _, x_r, x_b = _side_section_x(lay, zz)[:3]
        ym = 0.5 * (yb + yt)
        xr = _lerp(x_r, x_b, _clamp((ym - y0) / max(0.05, y1 - y0), 0.0, 1.0)) + 0.002
        b.add(box(0.012, yt - yb, 0.020), mat, M(sx * xr, ym, zz), tint=tint, flat=True)


def _belt_trim_mat(lay):
    """Select chrome or satin-black lower window beltline weatherstrip molding material by brand & trim."""
    st = lay["st"]
    prof = lay["prof"]
    body = lay["body"]
    gr = st.get("grille", "")
    is_two_tone_luxury = bool(st.get("two_tone_upper") and body == "sedan")
    if (
        prof["is_sport_trim"]
        or prof["is_vf3"]
        or prof["is_g_wagon"]
        or body in ("pickup", "van", "cabover_truck", "mini_suv")
        or lay["is_jeep_open"]
        or lay["id"] in (
            "car_porsche_911", "car_bmw_m3", "car_audi_r8", "car_audi_tt",
            "car_lamborghini_huracan", "car_ferrari_488", "car_subaru_wrx",
            "car_mitsu_lancer", "car_honda_civic", "car_vinfast_vf5",
            "car_vinfast_vf7", "car_kia_ev6", "car_hyundai_ioniq5",
        )
    ):
        return "plastic_black" if (prof["is_vf3"] or lay["is_jeep_open"] or body == "cabover_truck") else "chrome_dark"
    if (
        is_two_tone_luxury
        or st.get("chrome_bumper")
        or gr in (
            "merc_classic", "merc_star", "panamericana", "maybach_vert",
            "audi_single", "rr_pantheon", "bentley_mesh", "maserati_trident",
            "kodo", "honda_wing", "chrome_shield", "v_motion", "trapezoid",
            "hex_bar", "dynamic_shield", "citroen_chev", "skoda_vert", "vw_bar",
            "cascading", "tiger_nose", "vf_v",
        )
    ):
        return "chrome"
    return "chrome_dark"


def _add_bumper_pdc_sensor(b, pos, pitch, yaw, center_mat, center_tint=1, rear=False):
    """Add flush ultrasonic parking sensor bezel ring + color-matched center cap onto curved bumper skin."""
    m = M(*pos, 0.0, yaw, 0.0) @ M(0, 0, 0, (-pi / 2 if rear else pi / 2) + pitch, 0, 0)
    b.add(cyl(0.0135, 0.0135, 0.004, 10), "#08090c", m @ M(0, 0.001, 0))
    b.add(cyl(0.0090, 0.0090, 0.005, 10), center_mat, m @ M(0, 0.0016, 0), tint=center_tint)


def _add_bumper_tow_cap(b, pos, pitch, yaw, lid_mat, lid_tint=1, rear=False):
    """Add flush tow-hook eye access cap recess with recessed dark shutline and pry notch."""
    m = M(*pos, 0.0, yaw, 0.0) @ M(0, 0, 0, pitch, 0, 0)
    sz_s = -1.0 if rear else 1.0
    b.add(box(0.052, 0.044, 0.004), "#08090c", m @ M(0, 0, sz_s * 0.001), flat=True)
    b.add(hs_bevel(box(0.042, 0.034, 0.005), 0.0015, 1), lid_mat, m @ M(0, 0, sz_s * 0.002), tint=lid_tint)
    b.add(box(0.009, 0.006, 0.006), "#06070a", m @ M(-0.014, -0.010, sz_s * 0.0026), flat=True)


def _add_quarter_beltline_trim(b, lay, sx, z1, z0):
    """Continue lower window beltline weatherstrip molding smoothly along fixed quarter glass sill."""
    if z1 - z0 < 0.06:
        return
    trim_mat = _belt_trim_mat(lay)
    hw = lay["W"] * 0.5
    zs = [_lerp(z1, z0, k / 3.0) for k in range(4)]
    row_in, row_out, seal_pts = [], [], []
    for zz in zs:
        xb = _side_section_x(lay, zz)[4]
        yb = _belt_y_at(lay, zz)
        x_o = min(hw - 0.002, xb + 0.002)
        x_i = xb - 0.008
        row_in.append((sx * x_i, yb + 0.006, zz))
        row_out.append((sx * x_o, yb + 0.006, zz))
        seal_pts.append((sx * (xb - 0.014), yb + 0.009, zz))
    b.add(solid_loft([row_in, row_out], thick=0.014), trim_mat)
    b.add(sweep(seal_pts, 0.0055, 5), "rubber")


def _add_door_shutline_seal(b, lay, sx, z_seam, w_z=0.010, recess=0.0070):
    """Add deeply recessed dark vertical door-cut shut-line backing seal strictly behind outer skin."""
    y0 = max(lay["y_door0"] + 0.004, _arch_y(lay, z_seam) + 0.006)
    y1 = _belt_y_at(lay, z_seam) - 0.004
    if y1 - y0 < 0.08:
        return
    pts = _side_profile_pts(lay, z_seam, y0, y1, tuck=recess)
    # Center plane shifted inward by half-thickness (7mm) so outer face sits strictly at `x - recess`
    row_f = [(sx * max(0.05, px - 0.007), py, z_seam + w_z * 0.5) for px, py in pts]
    row_r = [(sx * max(0.05, px - 0.007), py, z_seam - w_z * 0.5) for px, py in pts]
    b.add(solid_loft([row_f, row_r], thick=0.014), "#1b1e24", flat=True)


def _build_body_shell(B, lay, ap):
    """Build monocoque lower tub, fenders, curved nose & hood, wide pillars, roof, rear quarters, and hollow cargo bay."""
    L, W, H = lay["L"], lay["W"], lay["H"]
    st = lay["st"]
    prof = lay["prof"]
    body = lay["body"]
    zf, zr, ar = lay["zf"], lay["zr"], lay["ar"]
    h0, y_door0 = lay["h0"], lay["y_door0"]
    gap = lay["gap"]

    b = B.part("body", ground=True)
    g = B.part("glass")
    it = B.part("interior")

    z_front = L * 0.50 - lay["nose_sweep"]
    z_rear = lay["z_rear"]
    x_trunk_half = ap["x_ap_belt"] + 0.015

    # Two-tone upper paint routing (Maybach & Rolls-Royce: champagne/contrast upper hood, pillars, roof, deck; i3: black belt)
    is_two_tone_luxury = bool(st.get("two_tone_upper") and body == "sedan")
    is_two_tone_i3 = bool(st.get("two_tone_upper") and body == "hatch")
    upper_mat = "paint" if is_two_tone_luxury else ("#181b20" if is_two_tone_i3 else "paint")
    upper_tint = 2 if is_two_tone_luxury else (0 if is_two_tone_i3 else 1)

    # 1. Underbody chassis pan
    b.add(box(W * 0.58, max(0.028, lay["floor_y"] - h0 - 0.006), L * 0.76), "steel_dark", M(0, (h0 + lay["floor_y"] - 0.006) * 0.5, 0), flat=True)
    for zz_xm in (lay["zf"] - 0.42, lay["zr"] + 0.42):
        xm_w = min(W * 0.84, max(W * 0.60, _side_section_x(lay, zz_xm)[0] * 1.94))
        b.add(box(xm_w, max(0.026, lay["floor_y"] - h0 - 0.008), 0.10), "steel_dark",
              M(0, (h0 + lay["floor_y"] - 0.006) * 0.5, zz_xm), flat=True)

    # 2. Wheelhouse inner arch liners + clamped stamped fender flares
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
            b.add((V, F), "wheel_liner", flat=True)
            y_lin_top = lay["rw"] + ar_in + 0.012
            b.add(box(0.024, max(0.14, y_lin_top - ymin), ar_in * 1.80), "wheel_liner",
                  M(x_in, 0.5 * (ymin + y_lin_top), wz), flat=True)

            if prof["is_g_wagon"]:
                _build_g_wagon_flare(b, lay, sx, wz)
            elif body in ("suv", "mini_suv", "pickup", "crossover") or st.get("jeep_fender") or prof["is_mini"]:
                _build_arch_flare_ribbon(
                    b, lay, sx, wz,
                    w_rad=0.042 if body == "mini_suv" else (0.026 if prof["is_mini"] else 0.032),
                    flare_out=0.018 if body == "mini_suv" else (0.012 if prof["is_mini"] else 0.014),
                    mat="plastic_black", tint=0,
                )
            elif not lay["is_cabover"]:
                # Smooth stamped body-color wheel-arch flare lips on sedans, hatches, coupes & supercars
                _build_arch_flare_ribbon(
                    b, lay, sx, wz,
                    w_rad=0.026 if (body in ("supercar", "coupe") or prof["is_911"] or prof["is_sport_trim"]) else 0.022,
                    flare_out=0.011 if (body in ("supercar", "coupe") or prof["is_911"] or prof["is_sport_trim"]) else 0.008,
                    mat="paint", tint=1,
                )

    # 3. Continuous Rocker Sills + Sculpted Lower Rocker Side-Skirts + optional rugged side steps
    z_sill_1 = zf - ar * 0.42
    z_sill_0 = zr + ar * 0.42
    if z_sill_1 - z_sill_0 > 0.25:
        zs_sill = _z_samples(z_sill_1, z_sill_0, lay)
        sill_mat = "plastic_black" if body in ("suv", "mini_suv", "pickup", "jeep_open") else "paint"
        sill_tint = 0 if sill_mat == "plastic_black" else 1
        sk_len = max(0.35, (lay["z_df1"] - lay["z_door_end"]) * 0.96)
        sk_z = (lay["z_df1"] + lay["z_door_end"]) * 0.5
        for sx in (1, -1):
            b.add(
                _make_side_panel(lay, sx, zs_sill, lambda z: max(h0, _arch_y(lay, z, base_lo=h0) + 0.002), lambda z: max(h0 + 0.055, y_door0 - gap * 0.7), thick=0.068),
                sill_mat, tint=sill_tint,
            )
            b.add(box(0.110, 0.026, sk_len), "plastic_black", M(sx * (W * 0.5 - 0.095), y_door0 - 0.010, sk_z), flat=True)
            # Sculpted curved lower rocker side-skirt aero blades & strakes (zero width overshoot or door clip!)
            has_side_step = bool(st.get("side_step") or prof["is_g_wagon"])
            if not lay["is_jeep_open"] and not has_side_step:
                z_sk_f = min(z_sill_1 - 0.02, lay["z_df1"] + 0.04)
                z_sk_r = max(z_sill_0 + 0.02, lay["z_door_end"] - 0.04)
                if z_sk_f - z_sk_r > 0.25:
                    zs_sk = [z_sk_f - k * (z_sk_f - z_sk_r) / 8.0 for k in range(9)]
                    y_sk_lo = h0 + 0.014
                    y_sk_hi = min(y_door0 - gap - 0.004, h0 + (0.042 if prof["is_sport_trim"] else 0.034))
                    sk_out_off = 0.010 if prof["is_sport_trim"] else 0.005
                    sk_mat = "chrome_dark" if prof["is_sport_trim"] else "plastic_black"
                    sk_row_in, sk_row_out, sk_row_top = [], [], []
                    for zz in zs_sk:
                        x_s_z, x_r_z = _side_section_x(lay, zz)[:2]
                        x_out_z = min(W * 0.5 - 0.002, max(x_r_z + 0.008, x_r_z + sk_out_off))
                        x_in_z = max(0.08, x_s_z - 0.022)
                        sk_row_in.append((sx * x_in_z, y_sk_lo, zz))
                        sk_row_out.append((sx * x_out_z, y_sk_lo + 0.004, zz))
                        sk_row_top.append((sx * (x_out_z - 0.008), y_sk_hi, zz))
                    b.add(solid_loft([sk_row_in, sk_row_out, sk_row_top], thick=0.012), sk_mat)
                    if prof["is_sport_trim"]:
                        # Swept rear rocker aero winglet strake ahead of rear wheel arch (strictly clear of door!)
                        z_wing_r = z_sk_r
                        z_wing_f = min(lay["z_door_end"] - gap - 0.01, z_sk_r + 0.14) if lay["z_door_end"] - z_sk_r > 0.06 else (z_sk_r + 0.12)
                        y_wing_top_max = (y_door0 - gap - 0.003) if z_wing_f > lay["z_door_end"] - gap else min(y_door0 + 0.026, h0 + 0.072)
                        zw_pts = [z_wing_f, _lerp(z_wing_f, z_wing_r, 0.5), z_wing_r]
                        w_lo, w_hi = [], []
                        for wk_i, zz in enumerate(zw_pts):
                            x_r_z = _side_section_x(lay, zz)[1]
                            x_out_z = min(W * 0.5 - 0.002, x_r_z + sk_out_off + 0.003)
                            y_t_w = _lerp(y_sk_hi, y_wing_top_max, (wk_i / 2.0) ** 0.85)
                            w_lo.append((sx * (x_out_z - 0.008), y_sk_lo + 0.004, zz))
                            w_hi.append((sx * x_out_z, y_t_w, zz))
                        b.add(solid_loft([w_lo, w_hi], thick=0.010), sk_mat)
                    elif lay["id"] in ("car_vinfast_vf8", "car_vinfast_vf9", "car_toyota_camry", "car_mazda_3", "car_hyundai_tucson", "car_mazda_cx5", "car_mazda_cx8") or is_two_tone_luxury:
                        # Slim metallic lower rocker sill accent blade
                        acc_pts = [(sx * min(W * 0.5 - 0.002, _side_section_x(lay, zz)[1] + 0.006), y_sk_hi + 0.001, zz) for zz in zs_sk[1:-1]]
                        b.add(sweep(acc_pts, 0.0048, 5), "alu" if not is_two_tone_luxury else "chrome")
            if has_side_step:
                if prof["is_g_wagon"]:
                    z_st_f = zf - ar - 0.015
                    z_st_r = zr + ar + 0.015
                    step_l = max(0.85, z_st_f - z_st_r)
                    step_z = 0.5 * (z_st_f + z_st_r)
                    x_rk_g = _side_section_x(lay, step_z)[1]
                    x_step_out = min(W * 0.5 - 0.008, x_rk_g + 0.056)
                    x_step_in = x_rk_g - 0.040
                    step_w = max(0.080, x_step_out - x_step_in)
                    x_step_ctr = 0.5 * (x_step_in + x_step_out)
                    y_sb_lo = h0 + 0.016
                    y_sb_top = min(y_door0 - gap - 0.006, h0 + 0.054)
                    b.add(hs_bevel(box(step_w * 0.94, 0.016, step_l), 0.004, 2), "plastic_black", M(sx * x_step_ctr, y_sb_lo + 0.008, step_z))
                    b.add(hs_bevel(box(step_w, 0.020, step_l - 0.04), 0.005, 2), "alu", M(sx * x_step_ctr, y_sb_top - 0.010, step_z))
                    for z_cap in (step_z - step_l * 0.5 + 0.018, step_z + step_l * 0.5 - 0.018):
                        b.add(hs_bevel(box(step_w + 0.002, 0.024, 0.036), 0.005, 2), "plastic_black", M(sx * x_step_ctr, y_sb_top - 0.011, z_cap))
                    # 3 crisp longitudinal raised dark rubber non-slip tread strips on brushed aluminum running board
                    for k_tr in range(3):
                        x_tr = min(x_step_out - 0.010, x_rk_g + 0.014 + k_tr * 0.016)
                        b.add(box(0.007, 0.006, step_l - 0.08), "rubber", M(sx * x_tr, y_sb_top + 0.002, step_z), flat=True)
                else:
                    step_l = max(0.65, (lay["z_df1"] - lay["z_door_end"]) * 0.88)
                    step_z = (lay["z_df1"] + lay["z_door_end"]) * 0.5
                    x_step_ctr = min(W * 0.5 - 0.048, W * 0.5 - 0.028)
                    b.add(hs_bevel(box(0.095, 0.030, step_l), 0.008, 2), "plastic_black", M(sx * x_step_ctr, h0 + 0.022, step_z))
                    b.add(box(0.048, 0.010, step_l * 0.94), "alu", M(sx * min(W * 0.5 - 0.025, x_step_ctr + 0.018), h0 + 0.038, step_z), flat=True)
                    for dx_tr in (-0.012, 0.012):
                        b.add(box(0.006, 0.004, step_l * 0.88), "rubber", M(sx * min(W * 0.5 - 0.025, x_step_ctr + 0.018) + dx_tr, h0 + 0.044, step_z), flat=True)
                    for z_br in (step_z - step_l * 0.34, step_z, step_z + step_l * 0.34):
                        x_sill_br = _side_section_x(lay, z_br)[0]
                        x_br_in = min(x_sill_br - 0.045, x_step_ctr - 0.080)
                        x_br_out = x_step_ctr
                        br_w = max(0.060, x_br_out - x_br_in)
                        b.add(box(br_w, 0.022, 0.046), "steel_dark", M(sx * 0.5 * (x_br_in + x_br_out), h0 + 0.020, z_br), flat=True)
                        b.add(box(0.036, 0.072, 0.046), "steel_dark", M(sx * (x_sill_br - 0.035), h0 + 0.045, z_br), flat=True)

    # 4. Front Fenders, Curved Sculpted Nose Cone, Hood Bonnet & Fascia
    z_fend_0 = lay["z_df1"] + gap
    nx_pts = [-1.0, -0.72, -0.38, 0.0, 0.38, 0.72, 1.0]
    nx11 = [-1.0, -0.88, -0.74, -0.58, -0.42, 0.0, 0.42, 0.58, 0.74, 0.88, 1.0]
    xf0, xf1, xf2, xf3, xf4 = _side_section_x(lay, z_front)
    y_no = lay["y_nose"]
    y_fend_front = _belt_y_at(lay, z_front)
    gr_y = _lerp(h0 + 0.16, y_no - 0.04, 0.58)
    gr_h = _clamp((y_no - h0) * 0.48, 0.16, 0.29)
    y_air_top = _clamp(gr_y - gr_h * 0.48, h0 + 0.125, h0 + 0.195)
    nose_top_z = -0.052 if (not lay["is_boxy"] and not lay["is_cabover"]) else -0.022
    nose_mid_z = -0.020 if (not lay["is_boxy"] and not lay["is_cabover"]) else -0.012

    def _nose_brow_y(fx):
        ax = abs(fx)
        if prof["is_911"]:
            w_f = _smoothstep((ax - 0.30) / 0.38)
            brow = 0.030 * sin(_clamp((ax - 0.38) / 0.58, 0.0, 1.0) * pi)
            return _lerp(y_no - 0.022, y_fend_front + 0.004, w_f) + brow
        if prof["is_g_wagon"]:
            return y_no + (0.024 if ax <= 0.48 else 0.0)
        if prof["is_mini"] or prof["is_round_bug"]:
            # Clamshell hood brow blending smoothly over round headlamp fender arch
            brow_m = 0.012 * sin(_clamp((ax - 0.42) / 0.50, 0.0, 1.0) * pi)
            return _lerp(y_no - 0.004 * (ax * ax), y_fend_front, _smoothstep(ax)) + brow_m
        return _lerp(y_no - 0.006 * (ax * ax), y_fend_front, _smoothstep(ax))

    if z_front - z_fend_0 > 0.06:
        z_sc_mini = (lay["z_df1"] + 0.084) if prof["is_mini"] else None
        extra_f_zs = (z_sc_mini - 0.06, z_sc_mini, z_sc_mini + 0.06) if z_sc_mini is not None else None
        zs_f = _z_samples(z_front, z_fend_0, lay, extra_zs=extra_f_zs)
        z_f_arch_end = min(z_front - 0.06, zf + ar * 1.02)

        def _fender_front_z(ax, py, z):
            if z <= z_f_arch_end:
                return z
            u_w = _clamp((z - z_f_arch_end) / max(0.05, z_front - z_f_arch_end), 0.0, 1.0)
            if prof["is_911"]:
                # Round frog-eye outer fender corner back smoothly instead of a flat shovel wall
                corner_back = -0.022 * (_smoothstep((ax - (xf2 * 0.60)) / max(0.08, xf2 * 0.40)) ** 1.1)
                if py < y_air_top:
                    t_below = _clamp((y_air_top - py) / max(0.05, y_air_top - h0), 0.0, 1.0)
                    z_edge = max(z_f_arch_end + 0.02, _nose_z_at_x(lay, xf2 - 0.004) + 0.004 - 0.024 * t_below + corner_back)
                else:
                    lvl_t = _clamp((py - y_air_top) / max(0.05, y_fend_front - y_air_top), 0.0, 1.0)
                    z_off = _lerp(0.004, nose_mid_z, lvl_t / 0.55) if lvl_t <= 0.55 else _lerp(nose_mid_z, nose_top_z, (lvl_t - 0.55) / 0.45)
                    z_edge = max(z_f_arch_end + 0.02, _nose_z_at_x(lay, ax) + z_off + corner_back)
                return _lerp(z_f_arch_end, z_edge, u_w)
            lvl_t = _clamp((py - y_air_top) / max(0.05, y_fend_front - y_air_top), 0.0, 1.0)
            if lvl_t <= 0.55:
                z_off = _lerp(0.004, nose_mid_z, lvl_t / 0.55)
            else:
                z_off = _lerp(nose_mid_z, nose_top_z, (lvl_t - 0.55) / 0.45)
            chin_wrap = 0.0
            if (not lay["is_boxy"]) and (not lay["is_cabover"]) and (not prof["is_m3"]) and (not prof["is_x6"]) and (not prof["is_huracan"]) and py < y_air_top:
                t_below = _clamp((y_air_top - py) / max(0.05, y_air_top - h0), 0.0, 1.0)
                chin_wrap = -0.014 * (0.35 + 0.65 * t_below)
            z_edge = max(z_f_arch_end + 0.02, _nose_z_at_x(lay, ax) + z_off + chin_wrap)
            return _lerp(z_f_arch_end, z_edge, u_w)

        for sx in (1, -1):
            b.add(
                _make_side_panel(
                    lay, sx, zs_f,
                    lambda z: max(h0 + 0.045 * _smoothstep((z - (zf + ar * 0.72)) / max(0.06, ar * 0.32)), _arch_y(lay, z)),
                    lambda z: _belt_y_at(lay, z),
                    thick=0.055,
                    front_z_warp=_fender_front_z,
                ),
                "paint", tint=1,
            )
            if prof["is_mini"]:
                # MINI Cooper front-fender chrome side-scuttle indicator badge ahead of front door
                z_sc = lay["z_df1"] + 0.084
                if z_sc + 0.065 < z_front:
                    y_sc = max(_arch_y(lay, z_sc) + 0.058, _belt_y_at(lay, z_sc) - 0.084)
                    x_sc, m_sc = _surface_frame(lay, sx, z_sc, y_sc)
                    sc_proud = min(0.0055, max(0.0025, W * 0.5 - 0.002 - x_sc))
                    b.add(hs_bevel(box(0.009, 0.048, 0.136), 0.004, 2), "chrome", m_sc @ M(sc_proud - 0.003, 0.0, 0.0))
                    b.add(hs_bevel(box(0.009, 0.036, 0.118), 0.003, 1), "#111317", m_sc @ M(sc_proud - 0.002, 0.0, 0.0))
                    b.add(hs_bevel(box(0.010, 0.013, 0.122), 0.0025, 1), "chrome", m_sc @ M(sc_proud - 0.0005, 0.0, 0.0))
                    b.add(box(0.009, 0.011, 0.050), "lens_amber", m_sc @ M(sc_proud + 0.0005, 0.0, -sx * 0.022), flat=True)
            if prof["is_vf3"]:
                # VF3 thick matte-black front bumper corner cladding
                zs_fb = _z_samples(z_front, min(z_front - 0.10, zf + ar * 0.78), lay)
                if len(zs_fb) >= 2 and zs_fb[0] - zs_fb[-1] > 0.05:
                    b.add(_make_side_panel(lay, sx, zs_fb, lambda z: h0 + 0.02, lambda z: h0 + 0.25, thick=0.062), "plastic_black")
            if prof["is_corrugated"]:
                _add_corrugated_ribs(b, lay, z_fend_0 + 0.04, z_front - 0.06, lay["rw"] + 0.12, _belt_y_at(lay, zf) - 0.02, sx)
            if prof["is_g_wagon"]:
                # Iconic Mercedes G-Class fender-top amber turn signal pod
                zb_g = z_front - 0.14
                xb_g = _side_section_x(lay, zb_g)[4] - 0.085
                yb_g = _belt_y_at(lay, zb_g) + 0.018
                b.add(hs_bevel(box(0.040, 0.026, 0.092), 0.006, 2), "plastic_black", M(sx * xb_g, yb_g, zb_g))
                b.add(box(0.034, 0.016, 0.044), "lens_amber", M(sx * xb_g, yb_g + 0.008, zb_g + 0.020), flat=True)
            if prof["air_breather"] and not lay["is_cabover"]:
                b.add(box(0.020, 0.18, 0.065), "plastic_black", M(sx * (_side_section_x(lay, z_fend_0 + 0.04)[2] + 0.004), _belt_y_at(lay, z_fend_0 + 0.04) - 0.16, z_fend_0 + 0.04), flat=True)

    for sx in (1, -1):
        _add_door_shutline_seal(b, lay, sx, lay["z_df1"], w_z=0.009, recess=0.0070)

    # Sculpted Front Hood (11x11 smooth grid stopping cleanly clear of cowl plenum + curved nose brow & fender arches)
    hood_cowl_gap = min(0.026, max(0.012, (z_front - lay["z_cowl"]) * 0.14))
    z_hood_rear = lay["z_cowl"] + hood_cowl_gap
    z_hs = [z_front - k * (z_front - z_hood_rear) / 10.0 for k in range(11)]
    fx_hood = nx11

    is_bmw_hero = bool(prof["is_m3"] or prof["is_x6"])

    def _hood_surface_pt(fx, u_h):
        zz = _lerp(z_front, z_hood_rear, u_h)
        xb = _side_section_x(lay, zz)[4] - 0.004
        yb = _belt_y_at(lay, zz)
        crown = (0.040 if lay["is_round_bug"] else (0.018 if prof["is_911"] else 0.028)) * sin(u_h * pi)
        px = xb * fx
        ax = abs(fx)
        z_nose_edge = _nose_z_at_x(lay, px) + nose_top_z
        if prof["is_911"]:
            z_nose_edge -= 0.022 * (_smoothstep((ax - 0.60) / 0.40) ** 1.1)
        elif is_bmw_hero:
            # Contoured BMW hood-to-fascia wrap rolling forward identically to nose_grid top brow
            z_nose_edge += 0.028 * (1.0 - 0.35 * ax * ax)
        pz = _lerp(z_nose_edge, z_hood_rear, u_h ** 0.85)
        if u_h <= 1e-6:
            py = _nose_brow_y(fx)
            if is_bmw_hero:
                py -= 0.016 * (1.0 - 0.45 * ax * ax)
        else:
            if prof["is_911"]:
                w_fend = _smoothstep((ax - 0.30) / 0.38)
                frunk_dip = 0.068 * (1.0 - _smoothstep(u_h * 1.15)) * (1.0 - w_fend)
                brow_crest = 0.030 * sin(_clamp((ax - 0.38) / 0.58, 0.0, 1.0) * pi) * (1.0 - 0.65 * _smoothstep(u_h))
                py = yb - frunk_dip + brow_crest + crown * (1.0 - 0.72 * w_fend)
            elif prof["is_g_wagon"]:
                py = yb + (0.026 if ax <= 0.48 else crown * 0.4)
            elif prof["is_mini"] or prof["is_round_bug"]:
                brow_m = 0.012 * sin(_clamp((ax - 0.42) / 0.50, 0.0, 1.0) * pi) * (1.0 - _smoothstep(u_h))
                tuck_cl = -0.005 * _smoothstep((ax - 0.82) / 0.18)
                py = yb + crown * (1.0 - 0.82 * (ax ** 1.7)) + brow_m + tuck_cl
            elif is_bmw_hero:
                # Contoured hood wrap downward at leading edge + subtle central V-spine above kidneys
                wrap_drop = 0.016 * ((1.0 - _clamp(u_h / 0.24, 0.0, 1.0)) ** 1.3) * (1.0 - 0.45 * ax * ax)
                dome_y = crown * (1.0 - 0.86 * (ax ** 1.75)) + 0.010 * ((1.0 - _clamp(ax / 0.35, 0.0, 1.0)) ** 2)
                py = yb + dome_y - wrap_drop
            else:
                dome_y = crown * (1.0 - 0.86 * (ax ** 1.75)) + 0.010 * ((1.0 - _clamp(ax / 0.35, 0.0, 1.0)) ** 2)
                py = yb + dome_y
            if prof["is_bj212"] and ax < 0.7:
                py += 0.032
            if u_h >= 0.999:
                py -= 0.004
        return px, py, pz

    h_grid = [[_hood_surface_pt(fx, iz / 10.0) for fx in fx_hood] for iz in range(11)]
    hood_mat = upper_mat if (is_two_tone_luxury or is_two_tone_i3) else "paint"
    hood_tint = upper_tint if (is_two_tone_luxury or is_two_tone_i3) else 1
    hood_thick = 0.022 if (prof["is_mini"] or prof["is_round_bug"]) else 0.026
    b.add(solid_loft(h_grid, thick=hood_thick), hood_mat, tint=hood_tint)

    if is_two_tone_luxury:
        # Chrome shoulder coachline separating upper & lower two-tone paint on hood/doors/quarters
        for sx in (1, -1):
            b.add(sweep([(sx * (_side_section_x(lay, zz)[4] - 0.002), _belt_y_at(lay, zz) - 0.004, zz) for zz in (z_front - 0.06, lay["z_cowl"], lay["z_door_end"], z_rear + 0.06)], 0.008, 5), "chrome")

    if prof["hood_crease"] and z_front - z_hood_rear > 0.40:
        us_rib = [0.10 + 0.82 * (k / 7.0) for k in range(8)]
        y_top_off = hood_thick * 0.5
        is_suv_rib = bool(prof["is_vf9"] or prof["is_fortuner"])
        rib_h = 0.0072 if is_suv_rib else 0.0095
        # Crisp narrow stamped twin hood character ribs conforming cleanly along curved hood surface
        for sx in (1, -1):
            rib_grid = []
            for k_u, uh in enumerate(us_rib):
                tk = k_u / 7.0
                env = sin(tk * pi) ** 0.75
                fx_c = sx * _lerp(0.32, 0.44, uh)
                row_r = []
                for dfx, h_wt in ((-0.022, 0.0), (-0.005, 1.0), (0.005, 1.0), (0.022, 0.0)):
                    px, py, pz = _hood_surface_pt(fx_c + sx * dfx, uh)
                    row_r.append((px, py + y_top_off - 0.0025 + rib_h * h_wt * env, pz))
                rib_grid.append(row_r)
            b.add(solid_loft(rib_grid, thick=0.007), hood_mat, tint=hood_tint)
        # Subtle sculpted central power-dome on hero performance & SUV models
        is_dome_hero = bool(
            prof["is_mustang"] or prof["is_m3"] or prof["is_fortuner"] or prof["is_vf9"]
            or prof["is_g_wagon"] or lay["id"] == "car_chevy_camaro"
        )
        if is_dome_hero:
            dome_h = 0.016 if (prof["is_mustang"] or prof["is_m3"] or prof["is_g_wagon"]) else 0.009
            dome_fxs = (-0.25, -0.15, 0.0, 0.15, 0.25)
            dome_wts = (0.0, 0.76, 1.0, 0.76, 0.0)
            dome_grid = []
            for k_u, uh in enumerate(us_rib):
                env = sin((k_u / 7.0) * pi) ** 0.80
                row_d = []
                for dfx, dwt in zip(dome_fxs, dome_wts):
                    px, py, pz = _hood_surface_pt(dfx, uh)
                    row_d.append((px, py + y_top_off - 0.003 + dome_h * dwt * env, pz))
                dome_grid.append(row_d)
            b.add(solid_loft(dome_grid, thick=0.009), hood_mat, tint=hood_tint)
            if prof["is_mustang"]:
                for sx_v in (1, -1):
                    px_v, py_v, pz_v = _hood_surface_pt(sx_v * 0.24, 0.58)
                    b.add(hs_bevel(box(0.068, 0.009, 0.14), 0.003, 1), "#101216", M(px_v, py_v + y_top_off + 0.004, pz_v, 0.08, 0.0, -sx_v * 0.12))

    if st.get("hood_scoop"):
        zm_h = (z_front + lay["z_cowl"]) * 0.52
        b.add(hs_bevel(box(0.38, 0.050, 0.32), 0.012, 2), hood_mat, M(0, _belt_y_at(lay, zm_h) + 0.028, zm_h), tint=hood_tint)
        b.add(box(0.28, 0.028, 0.020), "plastic_black", M(0, _belt_y_at(lay, zm_h) + 0.024, zm_h + 0.15), flat=True)
    elif prof["is_vf9"]:
        # VF9 signature front hood aero pass-through lip
        b.add(box(W * 0.44, 0.024, 0.075), "plastic_black", M(0, lay["y_nose"] + 0.020, z_front - 0.09), flat=True)

    # Curved wrap-around Front Nose Fascia + Seamless Recessed Air-Dam + Lower Grille Surround Bevel + Lip/Skid + PDC/Tow-Hook
    nx_f = [-1.0, -0.94, -0.86, -0.76, -0.60, -0.44, -0.22, 0.0, 0.22, 0.44, 0.60, 0.76, 0.86, 0.94, 1.0] if (prof["is_911"] or is_bmw_hero or prof["is_huracan"]) else nx11
    if prof["is_911"]:
        # Single unified 6-row fascia skin on 911 with rounded frog-eye outer corners (zero boxy corner shelf!)
        f9_grid = []
        for x_lvl, y_fn, z_cheek, z_rec in (
            (xf4 - 0.004, lambda fx: _nose_brow_y(fx), nose_top_z, nose_top_z),
            (xf3 - 0.004, lambda fx: _lerp(y_air_top, _nose_brow_y(fx), 0.55), nose_mid_z, nose_mid_z),
            (xf2 - 0.004, lambda fx: y_air_top + 0.004, 0.004, -0.020),
            (_lerp(xf1, xf2, 0.65) - 0.005, lambda fx: _lerp(h0 + 0.052, y_air_top + 0.004, 0.65), -0.002, -0.024),
            (_lerp(xf0, xf1, 0.55) - 0.008, lambda fx: _lerp(h0 + 0.052, y_air_top + 0.004, 0.30), -0.009, -0.022),
            (xf0 - 0.012, lambda fx: h0 + 0.052, -0.014, -0.020),
        ):
            row = []
            for fx in nx_f:
                ax = abs(fx)
                px = x_lvl * fx
                w_out = _smoothstep((ax - 0.42) / 0.18)
                corner_back = -0.022 * (_smoothstep((ax - 0.60) / 0.40) ** 1.1)
                z_d = _lerp(z_rec, z_cheek, w_out) + corner_back
                pz_ref = _nose_z_at_x(lay, _lerp(px, (xf2 - 0.004) * fx, w_out))
                row.append((px, y_fn(fx), pz_ref + z_d))
            f9_grid.append(row)
        b.add(solid_loft(f9_grid, thick=0.028), "paint", tint=1)
    else:
        nose_grid = []
        for lvl_t, x_lvl, z_off in (
            (1.0, xf4 - 0.004, nose_top_z),
            (0.55, xf3 - 0.004, nose_mid_z),
            (0.0, xf2 - 0.004, 0.004),
        ):
            row = []
            for fx in nx_f:
                ax = abs(fx)
                px = x_lvl * fx
                z_extra = (0.028 if lvl_t >= 0.99 else 0.014 * lvl_t) * (1.0 - 0.35 * ax * ax) if is_bmw_hero else 0.0
                y_extra = -0.016 * (1.0 - 0.45 * ax * ax) if (is_bmw_hero and lvl_t >= 0.99) else 0.0
                pz = _nose_z_at_x(lay, px) + z_off + z_extra
                py = _lerp(y_air_top, _nose_brow_y(fx) + y_extra, lvl_t)
                row.append((px, py, pz))
            nose_grid.append(row)
        b.add(solid_loft(nose_grid, thick=0.030), "paint", tint=1)

        # Continuous sculpted lower bumper wrapping cheeks seamlessly into central air-dam + enclosed deep BMW/Huracan air curtains
        lb_grid = []
        for lvl_t, y_v, z_cheek, z_recess in (
            (1.0, y_air_top + 0.004, 0.005, -0.022),
            (0.68, _lerp(h0 + 0.054, y_air_top + 0.004, 0.68), 0.006, -0.026),
            (0.34, _lerp(h0 + 0.054, y_air_top + 0.004, 0.34), 0.005, -0.024),
            (0.0, h0 + 0.054, 0.003, -0.020),
        ):
            x_lvl = max(0.30, _flank_x_at_y(lay, z_front, y_v) - 0.004)
            row = []
            v_env = sin(lvl_t * pi) ** 0.72
            for fx in nx_f:
                ax = abs(fx)
                px = x_lvl * fx
                if is_bmw_hero:
                    # Solid proud bottom & upper perimeter with smoothly ramped outer air-curtain pockets (zero corner tear)
                    w_center = 1.0 - _smoothstep((ax - 0.28) / 0.14)
                    w_side_l = _smoothstep((ax - 0.48) / 0.10)
                    w_side_r = 1.0 - _smoothstep((ax - 0.80) / 0.10)
                    w_bay = w_side_l * w_side_r * v_env
                    w_rib = sin(_clamp((ax - 0.40) / 0.16, 0.0, 1.0) * pi) * v_env
                    z_d = _lerp(z_cheek, z_recess - 0.010, w_center) - 0.038 * w_bay + 0.010 * w_rib
                elif prof["is_huracan"]:
                    # Huracan sharp forward center wedge prow flanked by smoothly enclosed outer Y-intake bays
                    w_prow = (1.0 - _smoothstep(ax / 0.26)) * (0.35 + 0.65 * v_env)
                    w_bay = _smoothstep((ax - 0.38) / 0.10) * (1.0 - _smoothstep((ax - 0.80) / 0.10)) * v_env
                    z_d = z_cheek + 0.018 * w_prow - 0.036 * w_bay
                else:
                    w_out_b = _smoothstep((ax - 0.40) / 0.16)
                    chin_wrap = 0.0
                    if (not lay["is_boxy"]) and (not lay["is_cabover"]):
                        t_below = _clamp((y_air_top - y_v) / max(0.05, y_air_top - h0), 0.0, 1.0)
                        chin_wrap = -0.014 * (_smoothstep((ax - 0.62) / 0.38) ** 1.2) * (0.35 + 0.65 * t_below)
                    z_d = _lerp(z_recess, z_cheek, w_out_b) + chin_wrap
                row.append((px, y_v, _nose_z_at_x(lay, px) + z_d))
            lb_grid.append(row)
        b.add(solid_loft(lb_grid, thick=0.026), "plastic_black" if prof["is_vf3"] else "paint", tint=(0 if prof["is_vf3"] else 1))

    if prof["is_vf3"]:
        # VF3 full matte-black front lower bumper cladding
        vf3_bump = [
            [((xf0 - 0.012) * fx, h0 + 0.042, _nose_z_at_x(lay, (xf0 - 0.012) * fx) - 0.016) for fx in nx_pts],
            [((xf2 - 0.004) * fx, h0 + 0.245, _nose_z_at_x(lay, (xf2 - 0.004) * fx) + 0.004) for fx in nx_pts],
        ]
        b.add(solid_loft(vf3_bump, thick=0.034), "plastic_black")

    # Recessed central lower air-dam dark backing & horizontal louver slats inside pocket
    aw = (xf2 - 0.012) * 0.43
    air_xs = [aw * fx for fx in (-1.0, -0.55, 0.0, 0.55, 1.0)]
    air_grid = [
        [(ax, h0 + 0.062, _nose_z_at_x(lay, ax) - 0.011) for ax in air_xs],
        [(ax, y_air_top + 0.006, _nose_z_at_x(lay, ax) - 0.010) for ax in air_xs],
    ]
    b.add(solid_loft(air_grid, thick=0.016), "plastic_black")
    for slat_t in (0.36, 0.68):
        ys = _lerp(h0 + 0.066, y_air_top, slat_t)
        b.add(solid_loft([
            [(ax * 0.94, ys - 0.005, _nose_z_at_x(lay, ax * 0.94) - 0.004) for ax in air_xs],
            [(ax * 0.94, ys + 0.005, _nose_z_at_x(lay, ax * 0.94) - 0.004) for ax in air_xs],
        ], thick=0.010), "steel_dark")

    # Crisp chrome / gloss-black lower grille surround bevel framing lower intake mouth where appropriate
    if not lay["is_jeep_open"] and not st.get("chrome_bumper") and not lay["is_cabover"] and not prof["is_vf3"] and not prof["is_g_wagon"]:
        is_chrome_lg = bool(
            is_two_tone_luxury
            or (
                lay["brand"] in ("Mercedes-Benz", "Audi", "Rolls-Royce", "Bentley", "Maserati", "Toyota", "Honda", "Mitsubishi", "Hyundai", "Kia", "VinFast")
                and not prof["is_sport_trim"]
                and not lay["is_ev"]
                and lay["id"] not in ("car_hyundai_tucson", "car_kia_sportage", "car_mitsu_triton", "car_toyota_hilux")
            )
            or lay["id"] in ("car_vinfast_lux_a20", "car_vinfast_lux_sa20", "car_vinfast_president")
        )
        lg_mat = "chrome" if is_chrome_lg else "chrome_dark"
        y_lg_bot = h0 + 0.063
        y_lg_top = y_air_top + 0.008
        b_xs_t = [(-aw - 0.018) * (1.0 - 0.5 * k) if k < 2 else (0.0 if k == 2 else (aw + 0.018) * (0.5 * (k - 2))) for k in range(5)]
        b_xs_b = [(-aw - 0.010) * (1.0 - 0.5 * k) if k < 2 else (0.0 if k == 2 else (aw + 0.010) * (0.5 * (k - 2))) for k in range(5)]
        # Upper eyebrow bevel + lower lip bevel
        b.add(solid_loft([
            [(px, y_lg_top - 0.006, _nose_z_at_x(lay, px) + 0.005) for px in b_xs_t],
            [(px, y_lg_top + 0.007, _nose_z_at_x(lay, px) + 0.003) for px in b_xs_t],
        ], thick=0.014), lg_mat)
        b.add(solid_loft([
            [(px, y_lg_bot - 0.005, _nose_z_at_x(lay, px) + 0.005) for px in b_xs_b],
            [(px, y_lg_bot + 0.006, _nose_z_at_x(lay, px) + 0.003) for px in b_xs_b],
        ], thick=0.014), lg_mat)
        # Left & right angled cheek bezel bars
        for sx in (1, -1):
            b.add(sweep([
                (sx * (aw + 0.014), y_lg_top, _nose_z_at_x(lay, sx * (aw + 0.014)) + 0.004),
                (sx * (aw + 0.008), y_lg_bot, _nose_z_at_x(lay, sx * (aw + 0.008)) + 0.004),
            ], 0.0085, 6), lg_mat)

    # Front lip / skid splitter tailored by trim
    is_rugged_skid = lay["id"] in (
        "car_toyota_fortuner", "car_mitsu_xpander", "car_mitsu_pajero_sport", "car_ford_ranger",
        "car_ford_everest", "car_toyota_land_cruiser", "car_toyota_prado", "car_toyota_hilux",
        "car_mitsu_triton", "car_isuzu_mux", "car_isuzu_dmax", "car_nissan_terra", "car_nissan_navara",
        "car_vw_amarok", "car_chevy_trailblazer", "car_chevy_colorado",
    )
    if st.get("chrome_bumper"):
        chin_grid = [
            [((xf0 - 0.020) * fx, h0 + 0.044, _nose_z_at_x(lay, (xf0 - 0.020) * fx) + 0.022) for fx in nx_pts],
            [((xf1 - 0.020) * fx, h0 + 0.125, _nose_z_at_x(lay, (xf1 - 0.020) * fx) + 0.024) for fx in nx_pts],
        ]
        b.add(solid_loft(chin_grid, thick=0.028), "chrome")
        for sx in (1, -1):
            b.add(hs_bevel(box(0.036, 0.115, 0.038), 0.006, 2), "chrome", M(sx * W * 0.18, h0 + 0.095, _nose_z_at_x(lay, sx * W * 0.18) + 0.032))
    elif prof["is_sport_trim"]:
        # Sport/coupe/supercar sculpted front aero chin splitter
        if prof["is_911"]:
            lip_grid = [
                [((xf0 - 0.014) * fx, h0 + 0.034, _nose_z_at_x(lay, (xf2 - 0.004) * fx) + 0.012 - 0.032 * (abs(fx) ** 1.7)) for fx in nx_f],
                [((xf0 - 0.014) * fx, h0 + 0.054, _nose_z_at_x(lay, (xf2 - 0.004) * fx) - 0.006 - 0.028 * (abs(fx) ** 1.7)) for fx in nx_f],
            ]
            b.add(solid_loft(lip_grid, thick=0.016), "plastic_black")
        elif prof["is_huracan"]:
            # Huracan sharp cantilevered wedge front splitter with pointed center prow, tucked aero vanes & swept carbon endplate flicks
            h_fxs = (-1.0, -0.78, -0.45, 0.0, 0.45, 0.78, 1.0)
            lip_xs = [(xf0 - 0.010) * fx for fx in h_fxs]
            prow = lambda fx: 0.072 - 0.024 * (abs(fx) ** 0.85)  # noqa: E731
            lip_grid = [
                [(px, h0 + 0.025, _nose_z_at_x(lay, px) + prow(fx)) for px, fx in zip(lip_xs, h_fxs)],
                [(px, h0 + 0.039, _nose_z_at_x(lay, px) + prow(fx) - 0.020) for px, fx in zip(lip_xs, h_fxs)],
                [(px, h0 + 0.050, _nose_z_at_x(lay, px) + 0.004) for px in lip_xs],
            ]
            b.add(solid_loft(lip_grid, thick=0.011), "chrome_dark")
            for sx in (1, -1):
                wx_l = sx * (xf0 - 0.012)
                zw_l = _nose_z_at_x(lay, wx_l) + 0.032
                b.add(hs_bevel(box(0.012, 0.034, 0.064), 0.003, 1), "chrome_dark", M(wx_l, h0 + 0.044, zw_l, -0.38, sx * 0.10, 0))
                sx_str = sx * W * 0.14
                zs_str = _nose_z_at_x(lay, sx_str) + 0.012
                str_h = max(0.038, (y_air_top - h0 - 0.042) * 0.80)
                b.add(hs_bevel(box(0.011, str_h, 0.042), 0.003, 1), "chrome_dark", M(sx_str, h0 + 0.040 + str_h * 0.5, zs_str, 0.24, sx * 0.16, 0))
        elif is_bmw_hero:
            lip_xs = [(xf0 - 0.014) * fx for fx in nx_f]
            lip_grid = [
                [(px, h0 + 0.028, _nose_z_at_x(lay, px) + 0.020) for px in lip_xs],
                [(px, h0 + 0.046, _nose_z_at_x(lay, px) + 0.002) for px in lip_xs],
            ]
            b.add(solid_loft(lip_grid, thick=0.016), "chrome_dark" if prof["is_m3"] else "plastic_black")
        else:
            lip_xs = [(xf0 - 0.016) * fx for fx in nx_pts]
            lip_grid = [
                [(px, h0 + 0.034, _nose_z_at_x(lay, px) + 0.026) for px in lip_xs],
                [(px, h0 + 0.058, _nose_z_at_x(lay, px) + 0.010) for px in lip_xs],
            ]
            b.add(solid_loft(lip_grid, thick=0.018), "chrome_dark" if body == "supercar" else "plastic_black")
            for sx in (1, -1):
                wx_l = sx * (xf0 - 0.022)
                b.add(hs_bevel(box(0.022, 0.052, 0.056), 0.005, 2), "plastic_black", M(wx_l, h0 + 0.056, _nose_z_at_x(lay, wx_l) + 0.010))
    elif prof["is_suv_trim"]:
        val_xs = [(xf0 - 0.014 if is_bmw_hero else xf0 - 0.022) * fx for fx in (nx_f if is_bmw_hero else nx_pts)]
        y_val_lo = h0 + 0.028 if is_bmw_hero else h0 + 0.040
        y_val_hi = h0 + 0.046 if is_bmw_hero else h0 + 0.080
        b.add(solid_loft([
            [(px, y_val_lo, _nose_z_at_x(lay, px) + (0.002 if is_bmw_hero else 0.006)) for px in val_xs],
            [(px, y_val_hi, _nose_z_at_x(lay, px) + (0.000 if is_bmw_hero else 0.008)) for px in val_xs],
        ], thick=0.018 if is_bmw_hero else 0.024), "plastic_black")
        if is_rugged_skid or prof["is_vf3"]:
            sk_w = W * 0.24
            sk_xs = [sk_w * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
            sk_mat = "steel_dark" if prof["is_vf3"] else "alu"
            b.add(solid_loft([
                [(px, h0 + 0.034, _nose_z_at_x(lay, px) - 0.010) for px in sk_xs],
                [(px, h0 + 0.078, _nose_z_at_x(lay, px) + 0.018) for px in sk_xs],
            ], thick=0.018), sk_mat)
        else:
            # Sleek crossover/EV metallic horizontal skid accent bar (matches car_vf8_6view!)
            sk_w = W * 0.30
            sk_xs = [sk_w * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
            b.add(solid_loft([
                [(px, h0 + 0.042, _nose_z_at_x(lay, px) + 0.010) for px in sk_xs],
                [(px, h0 + 0.064, _nose_z_at_x(lay, px) + 0.016) for px in sk_xs],
            ], thick=0.014), "alu")
    else:
        # Clean city sedan/hatch front chin spoiler lip
        lip_xs = [(xf0 - 0.024) * fx for fx in nx_pts]
        b.add(solid_loft([
            [(px, h0 + 0.038, _nose_z_at_x(lay, px) + 0.014) for px in lip_xs],
            [(px, h0 + 0.068, _nose_z_at_x(lay, px) + 0.008) for px in lip_xs],
        ], thick=0.020), "plastic_black")

    # Recessed Fog-Light Housings neatly centered inside outer bumper cheeks (911 cooling vents, BMW deep air curtains, Huracan Y-intakes)
    if not prof["is_vf3"] and not lay["is_jeep_open"] and not st.get("chrome_bumper"):
        fog_y = _clamp(y_air_top - 0.042, h0 + 0.102, h0 + 0.160)
        if prof["is_911"]:
            for sx in (1, -1):
                x0_in = sx * (xf2 - 0.018) * 0.56
                x1_in = sx * (xf2 - 0.018) * 0.78
                xs_in_9 = [_lerp(x0_in, x1_in, k / 2.0) for k in range(3)]
                b.add(solid_loft([
                    [(px, fog_y - 0.022, _nose_z_at_x(lay, px) + 0.004) for px in xs_in_9],
                    [(px, fog_y + 0.022, _nose_z_at_x(lay, px) + 0.004) for px in xs_in_9],
                ], thick=0.010), "#0c0e12")
                for y_bar in (fog_y - 0.008, fog_y + 0.005):
                    b.add(sweep([(px, y_bar, _nose_z_at_x(lay, px) + 0.009) for px in xs_in_9], 0.0038, 5), "plastic_black")
                # Slim flush Porsche horizontal LED DRL/indicator blade nestled inside top lip of cooling bay
                b.add(sweep([(px, fog_y + 0.020, _nose_z_at_x(lay, px) + 0.010) for px in xs_in_9], 0.0042, 5), "led_drl")
        elif is_bmw_hero:
            # Deeply sculpted enclosed BMW M3 / X6 front bumper vertical air curtains + inner aero strakes (zero bottom tear)
            y_ac_lo = h0 + 0.080
            y_ac_hi = min(y_air_top + 0.002, lay["y_nose"] - 0.125)
            y_ac_mid = 0.5 * (y_ac_lo + y_ac_hi)
            for sx in (1, -1):
                x_ac_in = sx * (xf1 - 0.012) * 0.56
                x_ac_out = sx * (xf1 - 0.012) * 0.78
                xs_ac = [_lerp(x_ac_in, x_ac_out, k / 2.0) for k in range(3)]
                # Deep matte honeycomb backing cleanly recessed inside air curtain pocket
                b.add(solid_loft([
                    [(px, y_ac_lo + 0.008, _nose_z_at_x(lay, px) - 0.034) for px in xs_ac],
                    [(px, y_ac_hi - 0.004, _nose_z_at_x(lay, px) - 0.036) for px in xs_ac],
                ], thick=0.010), "#0b0d10")
                # Sculpted carbon-black L-shaped outer air-curtain frame & twin horizontal aero vanes inside bay
                b.add(sweep([
                    (x_ac_out, y_ac_lo + 0.010, _nose_z_at_x(lay, x_ac_out) - 0.018),
                    (x_ac_out, y_ac_hi - 0.006, _nose_z_at_x(lay, x_ac_out) - 0.018),
                    (_lerp(x_ac_out, x_ac_in, 0.65), y_ac_hi - 0.006, _nose_z_at_x(lay, _lerp(x_ac_out, x_ac_in, 0.65)) - 0.024),
                ], 0.0065, 6), "chrome_dark")
                for y_v in (y_ac_mid - 0.016, y_ac_mid + 0.016):
                    b.add(sweep([(px, y_v, _nose_z_at_x(lay, px) - 0.022) for px in xs_ac], 0.0048, 5), "chrome_dark")
                if prof["is_m3"]:
                    # Clean M3 vertical side-brake cooling duct slit recessed safely along outer air curtain cheek
                    x_slit = sx * (xf1 - 0.012) * 0.85
                    b.add(box(0.010, max(0.07, (y_ac_hi - y_ac_lo) * 0.66), 0.014), "#0b0d10", M(x_slit, y_ac_mid, _nose_z_at_x(lay, x_slit) - 0.006, 0, _nose_yaw_at_x(lay, x_slit)), flat=True)
        elif prof["is_huracan"]:
            # Deep outer Huracan wedge air intakes + crisp angled Y-splitter blades nested inside enclosed pocket
            y_hi_lo = h0 + 0.070
            y_hi_hi = min(y_air_top + 0.002, lay["y_nose"] - 0.095)
            for sx in (1, -1):
                xs_hi = [_lerp(sx * (xf2 - 0.014) * 0.46, sx * (xf2 - 0.014) * 0.80, k / 2.0) for k in range(3)]
                b.add(solid_loft([
                    [(px, y_hi_lo, _nose_z_at_x(lay, px) - 0.030) for px in xs_hi],
                    [(px, y_hi_hi, _nose_z_at_x(lay, px) - 0.030) for px in xs_hi],
                ], thick=0.010), "#0b0d10")
                xm_h = xs_hi[1]
                b.add(sweep([(xs_hi[0], y_hi_lo + 0.012, _nose_z_at_x(lay, xs_hi[0]) - 0.014), (xm_h, 0.5 * (y_hi_lo + y_hi_hi), _nose_z_at_x(lay, xm_h) - 0.012), (xs_hi[2], y_hi_hi - 0.012, _nose_z_at_x(lay, xs_hi[2]) - 0.014)], 0.0055, 5), "chrome_dark")
        else:
            for sx in (1, -1):
                fx_fog = sx * (xf2 - 0.020) * 0.69
                fz_fog = _nose_z_at_x(lay, fx_fog)
                fyaw = _nose_yaw_at_x(lay, fx_fog)
                b.add(hs_bevel(box(0.098, 0.056, 0.020), 0.005, 2), "plastic_black", M(fx_fog, fog_y, fz_fog + 0.008, 0, fyaw))
                b.add(box(0.080, 0.038, 0.014), "#101215", M(fx_fog, fog_y, fz_fog + 0.012, 0, fyaw), flat=True)
                if prof["is_sport_trim"] or lay["is_ev"]:
                    b.add(box(0.064, 0.012, 0.012), "glass_lamp", M(fx_fog, fog_y + 0.004, fz_fog + 0.016, 0, fyaw), flat=True)
                    b.add(box(0.074, 0.007, 0.012), "chrome_dark", M(fx_fog, fog_y - 0.010, fz_fog + 0.018, 0, fyaw), flat=True)
                else:
                    b.add(cyl(0.020, 0.020, 0.014, 12), "chrome", M(fx_fog - sx * 0.008, fog_y, fz_fog + 0.014, pi / 2, fyaw, 0))
                    b.add(cyl(0.014, 0.014, 0.016, 12), "glass_lamp", M(fx_fog - sx * 0.008, fog_y, fz_fog + 0.016, pi / 2, fyaw, 0))

    # Front grille & layered internal projector/DRL headlamps behind clear glass lenses
    _build_grille(b, lay, gr_y, xf3 * 1.02, gr_h)
    _build_headlamps(b, g, lay, y_no - 0.072)

    # Front license plate mounted cleanly on bumper crossbeam ABOVE recessed lower air dam
    pf_y = (h0 + 0.145) if prof["is_vf3"] else _clamp(y_air_top + (0.024 if prof["is_huracan"] else 0.036), h0 + 0.165, y_no - 0.11)
    pf_z = _nose_z_at_x(lay, 0.0) + (0.022 if prof["is_huracan"] else 0.036)
    b.add(box(0.53, 0.12, 0.052), "plastic_black", M(0, pf_y, pf_z - 0.026), flat=True)
    B.plate("F", (0.0, pf_y, pf_z + 0.004), rot=(0.0, 0.0, 0.0), size=(0.52, 0.11))

    # Front bumper flush parking sensor rings + tow-hook cap recess
    f_lid_mat = "steel_dark" if (prof["is_vf3"] or st.get("chrome_bumper") or lay["is_jeep_open"]) else "paint"
    f_lid_tint = 0 if f_lid_mat != "paint" else 1
    y_pdc_f = _clamp(y_air_top + 0.016, h0 + 0.135, y_no - 0.135)
    dy_nose_f = max(0.06, y_no - y_air_top)
    for sx in (1, -1):
        for frac in (0.56, 0.82):
            px_s = sx * _clamp((xf2 - 0.012) * frac, 0.285 if frac < 0.65 else 0.0, xf2 - 0.045)
            ys_p = y_pdc_f + (0.018 if frac > 0.65 else 0.0)
            t_nose = _clamp((ys_p - y_air_top) / dy_nose_f, 0.0, 1.0)
            z_off_s = _lerp(0.004, nose_mid_z, t_nose / 0.55) if t_nose <= 0.55 else _lerp(nose_mid_z, nose_top_z, (t_nose - 0.55) / 0.45)
            dz_dy_f = ((nose_mid_z - 0.004) / (0.55 * dy_nose_f)) if t_nose <= 0.55 else ((nose_top_z - nose_mid_z) / (0.45 * dy_nose_f))
            zs_p = _nose_z_at_x(lay, px_s) + z_off_s + (0.021 if prof["is_vf3"] else 0.016)
            pitch_f = atan2(dz_dy_f, 1.0)
            if not prof["is_vintage"] and not st.get("chrome_bumper") and not lay["is_jeep_open"]:
                _add_bumper_pdc_sensor(b, (px_s, ys_p, zs_p), pitch_f, _nose_yaw_at_x(lay, px_s), f_lid_mat, f_lid_tint, rear=False)
    x_th_f = -_clamp((xf2 - 0.012) * 0.68, 0.310, max(0.315, xf2 - 0.065))
    y_th_f = _clamp(y_air_top + 0.042, h0 + 0.155, y_no - 0.120)
    t_th = _clamp((y_th_f - y_air_top) / dy_nose_f, 0.0, 1.0)
    z_off_th = _lerp(0.004, nose_mid_z, t_th / 0.55) if t_th <= 0.55 else _lerp(nose_mid_z, nose_top_z, (t_th - 0.55) / 0.45)
    dz_dy_th = ((nose_mid_z - 0.004) / (0.55 * dy_nose_f)) if t_th <= 0.55 else ((nose_top_z - nose_mid_z) / (0.45 * dy_nose_f))
    z_th_f = _nose_z_at_x(lay, x_th_f) + z_off_th + (0.021 if prof["is_vf3"] else 0.016)
    pitch_th = atan2(dz_dy_th, 1.0)
    _add_bumper_tow_cap(b, (x_th_f, y_th_f, z_th_f), pitch_th, _nose_yaw_at_x(lay, x_th_f), "chrome" if st.get("chrome_bumper") else f_lid_mat, 0 if st.get("chrome_bumper") else f_lid_tint, rear=False)

    # Recessed windshield cowl intake strip & articulated wiper arms/blades
    _build_windshield_cowl(b, lay)

    # 5. Greenhouse: Windshield, Sculpted A/B/C/D Pillars, Cantrails & Crowned Roof
    zc, zwt, zrr = lay["z_cowl"], lay["z_ws_top"], lay["z_roof_rear"]
    rb = lay["roof_band"]
    y_cowl = _belt_y_at(lay, zc)
    xc_bot = _side_section_x(lay, zc)[4] - 0.016
    xc_top = _roof_x_at(lay, zwt)
    yc_top = _roof_y_at(lay, zwt)

    if rb > 0.0:
        u_w = _clamp(1.0 - rb / max(0.28, yc_top - y_cowl), 0.50, 0.90)
        z_wt_win = _lerp(zc, zwt, u_w)
        y_wt_win = _lerp(y_cowl, yc_top, u_w)
        x_wt_win = _lerp(xc_bot, xc_top, u_w)
        ws_pt, _, xb_ws, xt_ws, _ = _ws_surface_fn(lay)
        ws_grid = [
            [tuple(ws_pt(xb_ws * fx, 0.0)) for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)],
            [tuple(ws_pt(xt_ws * fx, 1.0)) for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)],
        ]
        g.add(solid_loft(ws_grid, thick=0.008), "glass")
        brow_grid = [
            [(-x_wt_win + 0.02, y_wt_win - 0.004, z_wt_win), (0.0, y_wt_win + 0.014, z_wt_win + 0.025), (x_wt_win - 0.02, y_wt_win - 0.004, z_wt_win)],
            [(-xc_top + 0.02, yc_top - 0.006, zwt), (0.0, yc_top + 0.018, zwt + 0.020), (xc_top - 0.02, yc_top - 0.006, zwt)],
        ]
        b.add(solid_loft(brow_grid, thick=0.034), "paint", tint=1)
    else:
        ws_pt, _, xb_ws, xt_ws, _ = _ws_surface_fn(lay)
        ws_grid = [
            [tuple(ws_pt(xb_ws * fx, 0.0)) for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)],
            [tuple(ws_pt(xt_ws * fx, 1.0)) for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)],
        ]
        g.add(solid_loft(ws_grid, thick=0.008), "glass")

    # Swept 5-station chamfered A-pillars + curved lofted top windshield header
    def _chamfered_pillar(p_in_f, p_out_f, p_out_r, p_in_r, ch=0.014):
        vf, vof, vor, vir = Vector(p_in_f), Vector(p_out_f), Vector(p_out_r), Vector(p_in_r)
        d_fo = vof - vf
        d_or = vor - vof
        d_ri = vir - vor
        c1 = min(ch, d_fo.length * 0.34, d_or.length * 0.34)
        c2 = min(ch, d_or.length * 0.34, d_ri.length * 0.34)
        u_fo = d_fo.normalized() if d_fo.length > 1e-6 else Vector((1, 0, 0))
        u_or = d_or.normalized() if d_or.length > 1e-6 else Vector((0, 0, -1))
        u_ri = d_ri.normalized() if d_ri.length > 1e-6 else Vector((-1, 0, 0))
        return [
            tuple(vf),
            tuple(vof - u_fo * c1),
            tuple(vof + u_or * c1),
            tuple(vor - u_or * c2),
            tuple(vor + u_ri * c2),
            tuple(vir),
        ]

    a_mat = "plastic_black" if (lay["is_mini"] or prof.get("is_minio") or prof["c_pillar"] == "floating_black") else upper_mat
    a_tint = 0 if a_mat != "paint" else upper_tint
    for sx in (1, -1):
        a_secs = []
        for k in range(5):
            tk = k / 4.0
            sm = _smoothstep(tk)
            zk_b = _lerp(zc, zwt, tk)
            xk_o = _lerp(xc_bot, xc_top, sm)
            xk_i = _lerp(xc_bot - 0.070, xc_top - 0.068, sm)
            yk_lo = _lerp(y_cowl - 0.012, yc_top - 0.016, tk) + 0.008 * sin(tk * pi)
            yk_hi = _lerp(y_cowl + 0.044, yc_top + 0.026, tk) + 0.008 * sin(tk * pi)
            a_secs.append(_chamfered_pillar(
                (sx * xk_i, yk_lo, zk_b + 0.030),
                (sx * xk_o, yk_lo, zk_b - 0.048),
                (sx * xk_o, yk_hi, zk_b - 0.048),
                (sx * xk_i, yk_hi, zk_b + 0.030),
                ch=0.013,
            ))
        b.add(loft(a_secs), a_mat, tint=a_tint)

    if st.get("roof_two_tone"):
        if lay["is_mini"] or lay["id"] in ("car_vinfast_vf5", "car_citroen_c3", "car_hyundai_venue", "car_suzuki_vitara"):
            roof_mat, roof_tint = "#f2f2ee", 0
        else:
            roof_mat, roof_tint = "#1c2026", 0
    elif st.get("canvas_top"):
        roof_mat, roof_tint = "canvas", 0
    else:
        roof_mat, roof_tint = upper_mat, upper_tint

    # Curved chamfered windshield header brow matching roof crown seamlessly (no sharp box ridge!)
    hdr_mat = roof_mat if not st.get("canvas_top") else "paint"
    hdr_tint = roof_tint if not st.get("canvas_top") else 1
    hdr_crown = 0.038 if lay["is_round_bug"] else 0.034
    hdr_xs = [-1.0, -0.84, -0.52, 0.0, 0.52, 0.84, 1.0]
    hdr_grid = []
    for dz_h, dy_h, sc_x in ((0.034, -0.004, 0.96), (0.006, 0.010, 0.99), (-0.032, 0.002, 0.99)):
        row_h = []
        for fx in hdr_xs:
            ax = abs(fx)
            px = xc_top * sc_x * fx
            cr = hdr_crown * (1.0 - (ax ** 1.85))
            row_h.append((px, yc_top + dy_h + cr * 0.72, zwt + dz_h + 0.012 * (1.0 - ax * ax)))
        hdr_grid.append(row_h)
    b.add(solid_loft(hdr_grid, thick=0.028), hdr_mat, tint=hdr_tint)

    if lay["is_open_top"]:
        for sx in (1, -1):
            hx = sx * lay["sx_d"]
            hz = lay["seat_z"] - 0.28
            hy = lay["y_belt"] + 0.03
            b.add(sweep([(hx - sx * 0.10, hy, hz), (hx - sx * 0.08, hy + 0.23, hz), (hx + sx * 0.08, hy + 0.23, hz), (hx + sx * 0.10, hy, hz)], 0.018, 6), "alu")
            if lay["is_mid_engine"]:
                # Mid-engine roadster speedster humps behind seats
                b.add(hs_bevel(box(0.28, 0.14, 0.42), 0.024, 2), "paint", M(hx, hy + 0.04, hz - 0.22), tint=1)
    else:
        if lay["has_rear_doors"]:
            zb = (lay["z_df0"] + lay["z_dr1"]) * 0.5
            xb_b = _side_section_x(lay, zb)[4] - 0.016
            xb_t = _roof_x_at(lay, zb)
            yb_b = _belt_y_at(lay, zb)
            yb_t = _roof_y_at(lay, zb)
            bp_mat = "canvas" if (lay["is_jeep_open"] and st.get("canvas_top")) else ("chrome" if is_two_tone_luxury else "plastic_black")
            for sx in (1, -1):
                # Recessed dark vertical B-pillar door-cut backing seal below beltline + upper B-pillar post
                _add_door_shutline_seal(b, lay, sx, zb, w_z=0.011, recess=0.0070)
                b.add(loft([
                    [(sx * (xb_b - 0.044), yb_b - 0.010, zb + 0.044), (sx * (xb_b - 0.002), yb_b - 0.010, zb + 0.044),
                     (sx * (xb_b - 0.002), yb_b - 0.010, zb - 0.044), (sx * (xb_b - 0.044), yb_b - 0.010, zb - 0.044)],
                    [(sx * (xb_t - 0.042), yb_t, zb + 0.042), (sx * xb_t, yb_t, zb + 0.042),
                     (sx * xb_t, yb_t, zb - 0.042), (sx * (xb_t - 0.042), yb_t, zb - 0.042)],
                ]), bp_mat, flat=True)

        # Smoothed 9x9 Cantrails & Crowned Roof with continuous cant-rail chamfer
        z_rf_pts = [zwt - k * (zwt - zrr) / 8.0 for k in range(9)]
        for sx in (1, -1):
            c_pts = [(sx * (_roof_x_at(lay, zz) - 0.018), _roof_y_at(lay, zz) + 0.002, zz) for zz in z_rf_pts]
            b.add(sweep(c_pts, 0.032, 10), roof_mat, tint=roof_tint)

        r_grid = []
        for iz, zz in enumerate(z_rf_pts):
            rx = _roof_x_at(lay, zz) - 0.004
            ry = _roof_y_at(lay, zz)
            if lay["is_mini"] and st.get("roof_two_tone"):
                rx += 0.018  # Iconic MINI floating overhang cap
            if st.get("canvas_top"):
                rx -= 0.022
            crown_r = 0.038 if lay["is_round_bug"] else 0.034
            r_grid.append([
                (-rx, ry - 0.006, zz),
                (-rx * 0.93, ry + crown_r * 0.24, zz),
                (-rx * 0.80, ry + crown_r * 0.56, zz),
                (-rx * 0.48, ry + crown_r * 0.86, zz),
                (0.0, ry + crown_r, zz),
                (rx * 0.48, ry + crown_r * 0.86, zz),
                (rx * 0.80, ry + crown_r * 0.56, zz),
                (rx * 0.93, ry + crown_r * 0.24, zz),
                (rx, ry - 0.006, zz),
            ])
        b.add(solid_loft(r_grid, thick=0.030), roof_mat, tint=roof_tint)

        if lay["is_mini"] and st.get("roof_two_tone"):
            # MINI Cooper signature contrasting white/silver floating roof crown drip-rail seam & curved rear lip
            rx_rf = _roof_x_at(lay, zrr) + 0.014
            ry_rf = _roof_y_at(lay, zrr)
            rx_ff = _roof_x_at(lay, zwt) + 0.010
            ry_ff = _roof_y_at(lay, zwt)
            seam_loop = [(rx_ff * fx, ry_ff - 0.006 + 0.018 * (1.0 - abs(fx) ** 1.85), zwt + 0.014) for fx in (-0.98, -0.50, 0.0, 0.50, 0.98)]
            seam_loop += [(_roof_x_at(lay, zz) + 0.014, _roof_y_at(lay, zz) - 0.010, zz) for zz in z_rf_pts[1:-1]]
            seam_loop += [(rx_rf * fx, ry_rf - 0.008 + 0.018 * (1.0 - abs(fx) ** 1.85), zrr - 0.010) for fx in (0.98, 0.50, 0.0, -0.50, -0.98)]
            seam_loop += [(-(_roof_x_at(lay, zz) + 0.014), _roof_y_at(lay, zz) - 0.010, zz) for zz in reversed(z_rf_pts[1:-1])]
            seam_loop.append(seam_loop[0])
            b.add(sweep([(x * 0.992, y - 0.004, z) for x, y, z in seam_loop], 0.0048, 6), "rubber")
            b.add(sweep(seam_loop, 0.0056, 6), "chrome")
            sp_fxs = (-0.86, -0.45, 0.0, 0.45, 0.86)
            b.add(solid_loft([
                [(rx_rf * fx, ry_rf + 0.034 * (1.0 - abs(fx) ** 1.85) + 0.006, zrr + 0.010) for fx in sp_fxs],
                [(rx_rf * fx, ry_rf + 0.034 * (1.0 - abs(fx) ** 1.85) + 0.016, zrr - 0.056) for fx in sp_fxs],
            ], thick=0.016), roof_mat, tint=roof_tint)

        if st.get("canvas_top"):
            # Visible transverse soft-top tubular roof bows across canvas top
            for zz in z_rf_pts[1:-1]:
                rx_b = _roof_x_at(lay, zz) - 0.03
                ry_b = _roof_y_at(lay, zz) + 0.022
                b.add(sweep([(-rx_b, ry_b - 0.018, zz), (0.0, ry_b + 0.016, zz), (rx_b, ry_b - 0.018, zz)], 0.013, 6), "steel_dark")

        if rb > 0.0:
            for sx in (1, -1):
                rb_grid_side = [
                    [(sx * (_roof_x_at(lay, zz) - 0.012), _roof_y_at(lay, zz) - rb, zz) for zz in z_rf_pts],
                    [(sx * (_roof_x_at(lay, zz) - 0.016), _roof_y_at(lay, zz) + 0.010, zz) for zz in z_rf_pts],
                ]
                b.add(solid_loft(rb_grid_side, thick=0.042), "paint", tint=1)

        if prof["has_roof_rails"] and not lay["is_jeep_open"] and body != "cabover_truck":
            # Anchored longitudinal roof rails with front/mid/rear mounting stanchions (zero floating bars!)
            rail_mat = "plastic_black" if (lay["id"] in ("car_vinfast_vf7", "car_merc_g_class", "car_hyundai_tucson", "car_bmw_x6", "car_porsche_macan") or prof["is_g_wagon"]) else "alu"
            z_r_f = _lerp(zwt, zrr, 0.14)
            z_r_r = _lerp(zwt, zrr, 0.92)
            z_rails = [z_r_f - k * (z_r_f - z_r_r) / 3.0 for k in range(4)]
            for sx in (1, -1):
                # Stanchion feet anchored cleanly into roof cantrail channel
                stanch_zs = [z_r_f + 0.02, z_r_r - 0.02]
                if z_r_f - z_r_r > 1.25:
                    stanch_zs.insert(1, 0.5 * (z_r_f + z_r_r))
                for z_st in stanch_zs:
                    x_st = sx * (_roof_x_at(lay, z_st) - 0.072)
                    y_st = _roof_y_at(lay, z_st) + 0.018
                    b.add(box(0.026, 0.036, 0.072), "plastic_black", M(x_st, y_st + 0.014, z_st), flat=True)
                rail_grid = [
                    [(sx * (_roof_x_at(lay, zz) - 0.084), _roof_y_at(lay, zz) + 0.034, zz) for zz in z_rails],
                    [(sx * (_roof_x_at(lay, zz) - 0.060), _roof_y_at(lay, zz) + 0.034, zz) for zz in z_rails],
                ]
                b.add(solid_loft(rail_grid, thick=0.022), rail_mat)

        no_ant = bool(
            lay["is_open_top"]
            or body in ("cabover_truck", "supercar")
            or prof["is_911"]
            or (lay["is_jeep_open"] and not st.get("canvas_top"))
        )
        if not no_ant:
            crown_r = 0.038 if lay["is_round_bug"] else 0.034
            if prof["has_whip_antenna"]:
                # Heritage & economy slim angled mast whip antenna
                is_front_mast = bool(lay["is_jeep_open"] or body == "van" or lay["id"] == "car_fiat_500")
                z_base = _clamp((zwt - 0.075) if is_front_mast else (zrr + 0.14), zrr + 0.07, zwt - 0.06)
                y_base = _roof_y_at(lay, z_base) + crown_r + 0.013
                y_b_f = _roof_y_at(lay, min(zwt - 0.02, z_base + 0.03)) + crown_r + 0.013
                y_b_r = _roof_y_at(lay, max(zrr + 0.02, z_base - 0.03)) + crown_r + 0.013
                pitch_r = -atan2(y_b_f - y_b_r, 0.06)
                b.add(hs_bevel(box(0.028, 0.013, 0.052), 0.004, 2), "plastic_black", M(0.0, y_base + 0.002, z_base, pitch_r, 0.0, 0.0))
                mast_mat = "chrome" if prof["is_vintage"] else "steel_dark"
                mast_tilt = -0.72
                mast_len = 0.205
                b.add(cyl(0.0065, 0.0052, 0.016, 8), mast_mat, M(0.0, y_base + 0.010, z_base, mast_tilt, 0.0, 0.0))
                mc_y = y_base + 0.009 + cos(mast_tilt) * (mast_len * 0.5)
                mc_z = z_base + sin(mast_tilt) * (mast_len * 0.5)
                b.add(cyl(0.0042, 0.0024, mast_len, 8), mast_mat, M(0.0, mc_y, mc_z, mast_tilt, 0.0, 0.0))
                tip_y = y_base + 0.009 + cos(mast_tilt) * mast_len
                tip_z = z_base + sin(mast_tilt) * mast_len
                b.add(sphere(0.0055, 8), mast_mat, M(0.0, tip_y, tip_z))
            else:
                # 5-station contoured aerodynamic roof shark-fin antenna hugging exact roof crown slope
                z_ant_r = zrr + 0.09
                z_ant_f = min(zwt - 0.07, z_ant_r + 0.155)
                if z_ant_f - z_ant_r > 0.08:
                    ant_zs = [_lerp(z_ant_r, z_ant_f, k / 4.0) for k in range(5)]
                    ant_hs = (0.056, 0.050, 0.036, 0.020, 0.007)
                    ant_ws = (0.022, 0.024, 0.022, 0.016, 0.008)
                    ant_top_ws = (0.006, 0.006, 0.005, 0.004, 0.003)
                    gask_lo, gask_hi, fin_secs = [], [], []
                    for zk, hk, wk, wtk in zip(ant_zs, ant_hs, ant_ws, ant_top_ws):
                        yk = _roof_y_at(lay, zk) + crown_r + 0.012
                        gask_lo.append((-wk * 0.65, yk + 0.001, zk))
                        gask_hi.append((wk * 0.65, yk + 0.001, zk))
                        fin_secs.append([
                            (-wk * 0.5, yk, zk),
                            (wk * 0.5, yk, zk),
                            (wtk * 0.5, yk + hk, zk),
                            (-wtk * 0.5, yk + hk, zk),
                        ])
                    b.add(solid_loft([gask_lo, gask_hi], thick=0.008), "plastic_black")
                    b.add(loft(fin_secs, caps=True), roof_mat, tint=roof_tint)

        # Wide Sculpted Rear Sail Pillars (C/D-pillars), Quarter Glass, Buttresses & Watertight Hatch/Barn Jambs
        z_q_front = lay["z_door_end"] - gap
        if body in ("pickup", "cabover_truck"):
            z_cb = lay["z_cab_back"]
            x_cb = _side_section_x(lay, z_cb)[4] - 0.016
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
                # Extended crew-cab side quarter glass (e.g., 4-seat Vinaxuki double cabover!)
                if z_q_front - z_cb > 0.20:
                    zq1, zq0 = z_q_front - 0.03, z_cb + 0.05
                    q_grid = [
                        [(sx * (_side_section_x(lay, zq1)[4] - 0.018), _belt_y_at(lay, zq1) + 0.008, zq1),
                         (sx * (x_cb - 0.018), y_cb_b + 0.008, zq0)],
                        [(sx * (_roof_x_at(lay, zq1) - 0.016), _roof_y_at(lay, zq1) - 0.012, zq1),
                         (sx * (x_cb_t - 0.016), y_cb_t - 0.012, zq0)],
                    ]
                    g.add(solid_loft(q_grid, thick=0.008), "glass")
            g.add(box((x_cb_t - 0.115) * 1.9, max(0.16, y_cb_t - y_cb_b - 0.06), 0.010), "glass", M(0, (y_cb_b + y_cb_t) * 0.5, z_cb), flat=True)

        elif lay["is_mid_engine"]:
            # Mid-engine supercar: 7-station C2 curved flying buttresses blending flush into rear haunches & engine cover!
            c2_me = _fastback_c2_fn(lay)
            z_butt_f = zrr + 0.02
            z_butt_r = z_rear + 0.02
            xb_top = _roof_x_at(lay, zrr)
            yb_top = _roof_y_at(lay, zrr)
            xb_bot = ap["xd_q"]
            yb_bot = _belt_y_at(lay, z_butt_r)
            x_eng_hw = ap["x_ap_roof"]
            x_eng_bot = ap["x_ap_belt"]
            for sx in (1, -1):
                butt_secs = []
                for k in range(7):
                    tk = k / 6.0
                    zk = _lerp(z_butt_f, z_butt_r, tk)
                    sm = _smoothstep(tk)
                    c2_y = c2_me(zk)[0]
                    yb_outer = _lerp(yb_top, _belt_y_at(lay, zk) + 0.006, sm)
                    x_in = _lerp(x_eng_hw, x_eng_bot, sm)
                    x_out = _lerp(xb_top, _side_section_x(lay, zk)[4] - 0.016, sm)
                    y_in_top = c2_y - 0.002 + 0.006 * sin(tk * pi)
                    y_out_top = _lerp(y_in_top + 0.004, yb_outer, 0.65)
                    drop_k = _lerp(0.105, 0.085, tk)
                    butt_secs.append([
                        (sx * x_in, y_in_top, zk),
                        (sx * x_out, y_out_top, zk),
                        (sx * x_out, y_out_top - drop_k, zk),
                        (sx * x_in, y_in_top - drop_k, zk),
                    ])
                b.add(loft(butt_secs), "paint", tint=1)
                # Seal lower rear quarter corner shoulder down to bumper sill
                b.add(solid_loft([
                    [(sx * x_eng_bot, ap["y_sill_rear"] - 0.01, z_butt_r), (sx * xb_bot, ap["y_sill_rear"] - 0.01, z_butt_r)],
                    [(sx * x_eng_bot, c2_me(z_butt_r)[0], z_butt_r), (sx * xb_bot, yb_bot + 0.006, z_butt_r)],
                ], thick=0.032), "paint", tint=1)
                # Side intake scoop behind door: Huracan uses deeply carved quarter pocket; other mid-engine cars get clean dark gill duct
                if not prof["is_huracan"]:
                    zs_in = z_q_front - 0.04
                    xs_in = _side_section_x(lay, zs_in)[2] + 0.002
                    b.add(box(0.032, 0.24, 0.12), "plastic_black", M(sx * xs_in, _belt_y_at(lay, zs_in) - 0.16, zs_in - 0.06), flat=True)
                else:
                    # Upper Huracan C-pillar engine bay intake vent gill cleanly recessed under flying buttress
                    z_up_in = z_butt_f - 0.04
                    x_up_in = _roof_x_at(lay, z_up_in) - 0.014
                    b.add(hs_bevel(box(0.014, 0.064, 0.115), 0.003, 1), "#0b0d10", M(sx * x_up_in, yb_top - 0.066, z_up_in, 0, sx * 0.06))
                if st.get("side_blade") or prof["is_r8"]:
                    # Iconic Audi R8 contrasting metallic/carbon sideblade panel!
                    z_bl_f, z_bl_r = z_q_front - 0.02, zr + 0.04
                    if z_bl_f - z_bl_r > 0.14:
                        zs_bl = _z_samples(z_bl_f, z_bl_r, lay)
                        b.add(_make_side_panel(lay, sx, zs_bl, lambda z: _arch_y(lay, z) + 0.02, lambda z: _belt_y_at(lay, z) + 0.008, thick=0.016), "chrome_dark")
                        b.add(solid_loft([
                            [(sx * (_side_section_x(lay, z_bl_f)[4] - 0.016), _belt_y_at(lay, z_bl_f), z_bl_f),
                             (sx * (_side_section_x(lay, z_bl_r)[4] - 0.016), _belt_y_at(lay, z_bl_r), z_bl_r)],
                            [(sx * (xb_top - 0.014), yb_top, zrr + 0.04),
                             (sx * (_side_section_x(lay, z_bl_r)[4] - 0.016), _lerp(_belt_y_at(lay, z_bl_r), c2_me(z_bl_r)[0], 0.35), z_bl_r)],
                        ], thick=0.022), "chrome_dark")
            b.add(box(x_eng_hw * 1.9, max(0.12, _belt_y_at(lay, z_butt_f) - lay["floor_y"]), 0.04), "leather_black", M(0, (lay["floor_y"] + _belt_y_at(lay, z_butt_f)) * 0.5, z_butt_f - 0.02), flat=True)
            g.add(box(x_eng_hw * 1.85, max(0.14, yb_top - _belt_y_at(lay, z_butt_f)), 0.010), "glass", M(0, (yb_top + _belt_y_at(lay, z_butt_f)) * 0.5, z_butt_f - 0.02), flat=True)
            # Seal mid-engine rear fascia vent mesh across [-x_eng_bot .. +x_eng_bot] from y_sill_rear up to engine lid!
            y_me_bot = ap["y_sill_rear"] - 0.012
            y_me_top = c2_me(z_rear)[0] - 0.010
            if y_me_top > y_me_bot + 0.04:
                xs_me = [-x_eng_bot, -x_eng_bot * 0.5, 0.0, x_eng_bot * 0.5, x_eng_bot]
                b.add(solid_loft([
                    [(px, y_me_bot, _tail_z_at_x(lay, px) + 0.016) for px in xs_me],
                    [(px, y_me_top, _tail_z_at_x(lay, px) + 0.016) for px in xs_me],
                ], thick=0.024), "#101216")
                for frac_m in (0.35, 0.65):
                    ym_sl = _lerp(y_me_bot, y_me_top, frac_m)
                    b.add(solid_loft([
                        [(px * 0.96, ym_sl - 0.004, _tail_z_at_x(lay, px * 0.96) + 0.004) for px in xs_me],
                        [(px * 0.96, ym_sl + 0.004, _tail_z_at_x(lay, px * 0.96) + 0.004) for px in xs_me],
                    ], thick=0.010), "steel_dark")

        elif lay["trunk"] == "decklid":
            # Sedan & 2-door coupe (with enclosed rear quarter glass + optional 6-window DLO!)
            z_deck = lay["z_cab_back"]
            xd_q = _side_section_x(lay, z_deck)[4] - 0.016
            yd_q = _belt_y_at(lay, z_deck)
            yr_r = _roof_y_at(lay, zrr)
            xr_r = _roof_x_at(lay, zrr)
            yc_q = _belt_y_at(lay, z_q_front)
            xc_q = _side_section_x(lay, z_q_front)[4] - 0.016

            # Determine C-pillar sail front base (leaves room for rear quarter glass on 2-door coupes & 6-window sedans!)
            c_base_span = 0.42 if prof["c_pillar"] == "opera" else (0.34 if not lay["has_rear_doors"] else 0.28)
            z_sail_f = max(z_deck + 0.22, min(z_q_front - 0.01, zrr + c_base_span * 0.55))
            if prof["is_911"]:
                z_sail_f = max(z_deck + 0.26, min(z_q_front - 0.18, z_q_front - 0.32))
                sail_top1 = max(zrr + 0.02, z_q_front - 0.04)
            else:
                if not lay["has_rear_doors"] or prof["six_window"]:
                    # Ensure clean quarter window when 2-door coupe or 6-window sedan!
                    z_sail_f = min(z_q_front - 0.16, max(z_deck + 0.24, zrr + 0.14))
                sail_top1 = max(zrr + 0.02, min(zrr + 0.28, z_sail_f - 0.04))
            yt1 = _roof_y_at(lay, sail_top1)
            xt1 = _roof_x_at(lay, sail_top1)
            xs_q = _side_section_x(lay, z_sail_f)[4] - 0.016
            ys_q = _belt_y_at(lay, z_sail_f)

            sail_mat = upper_mat if is_two_tone_luxury else "paint"
            sail_tint = upper_tint if is_two_tone_luxury else 1
            pw_c = ap["p_w"]
            for sx in (1, -1):
                if prof["is_911"]:
                    # Porsche 911: continuous curved teardrop quarter window + 7-station seamless fastback haunch sail (ZERO wall step!)
                    z_sail_f = max(z_deck + 0.50, min(z_q_front - 0.24, zrr - 0.28))
                    if z_q_front - z_sail_f > 0.12:
                        zq1 = z_q_front - 0.008
                        zq0 = z_sail_f + 0.02
                        zqt1 = min(zq1 - 0.01, zwt - 0.04)
                        xs_qt = _side_section_x(lay, z_sail_f)[4] - 0.016
                        ys_qt = _belt_y_at(lay, z_sail_f)
                        # Slim B-pillar post separating door glass and quarter glass
                        b.add(loft([
                            [(sx * (xc_q - 0.036), yc_q - 0.006, zq1 + 0.014), (sx * xc_q, yc_q - 0.006, zq1 - 0.016),
                             (sx * xc_q, yc_q + 0.018, zq1 - 0.016), (sx * (xc_q - 0.036), yc_q + 0.018, zq1 + 0.014)],
                            [(sx * (_roof_x_at(lay, zqt1) - 0.034), _roof_y_at(lay, zqt1) - 0.004, zqt1 + 0.014),
                             (sx * _roof_x_at(lay, zqt1), _roof_y_at(lay, zqt1) - 0.004, zqt1 - 0.016),
                             (sx * _roof_x_at(lay, zqt1), _roof_y_at(lay, zqt1) + 0.010, zqt1 - 0.016),
                             (sx * (_roof_x_at(lay, zqt1) - 0.034), _roof_y_at(lay, zqt1) + 0.010, zqt1 + 0.014)],
                        ]), "plastic_black", flat=True)
                        # Teardrop rear quarter glass tucked flush behind B-post & inside rear fender taper
                        y_tip_top = _lerp(ys_qt + 0.012, _roof_y_at(lay, zq0 + 0.06), 0.34)
                        x_tip_top = _lerp(xs_qt - 0.018, _roof_x_at(lay, zq0 + 0.06) - 0.018, 0.34)
                        q_grid = [
                            [(sx * (xc_q - 0.016), yc_q + 0.004, zq1 - 0.01), (sx * (xs_qt - 0.018), ys_qt + 0.004, zq0)],
                            [(sx * (_roof_x_at(lay, zqt1) - 0.016), _roof_y_at(lay, zqt1) - 0.012, zqt1 - 0.01),
                             (sx * x_tip_top, y_tip_top, zq0 + 0.06)],
                        ]
                        g.add(solid_loft(q_grid, thick=0.008), "glass")
                        _add_quarter_beltline_trim(b, lay, sx, zq1, zq0)

                    # 11-station C2 curved fastback C-pillar / haunch bridge connecting roof edge smoothly down to engine-lid shoulder
                    c2_911 = _fastback_c2_fn(lay)
                    sail_911_secs = []
                    for k in range(11):
                        tk = k / 10.0
                        zk = _lerp(zrr, z_deck, tk)
                        u_w = _clamp((zrr - zk) / max(0.08, zrr - z_sail_f), 0.0, 1.0)
                        x_in_k = _lerp(xr_r - pw_c * 0.88, ap["x_ap_belt"], _smoothstep(tk))
                        y_in_k = c2_911(zk)[0]
                        x_fend_k = _side_section_x(lay, zk)[4] - 0.016
                        y_fend_k = _belt_y_at(lay, zk)
                        if u_w < 1.0:
                            su = _smoothstep(u_w)
                            x_out_k = _lerp(xr_r, x_fend_k, su)
                            y_out_k = _lerp(y_in_k - 0.002, y_fend_k, su)
                        else:
                            x_out_k = x_fend_k
                            y_out_k = y_fend_k
                        x_mid_k = _lerp(x_in_k, x_out_k, 0.56)
                        y_mid_k = _lerp(y_in_k, y_out_k, 0.42) + 0.005
                        sail_911_secs.append([
                            (sx * x_in_k, y_in_k + 0.006, zk),
                            (sx * x_mid_k, y_mid_k + 0.005, zk),
                            (sx * x_out_k, y_out_k, zk),
                            (sx * x_out_k, y_out_k - 0.026, zk),
                            (sx * x_in_k, y_in_k - 0.026, zk),
                        ])
                    b.add(loft(sail_911_secs), sail_mat, tint=sail_tint)
                else:
                    # B-pillar / C-post + Enclosed Rear Quarter Glass when z_q_front > z_sail_f + 0.08
                    if z_q_front - z_sail_f > 0.08:
                        zq1 = z_q_front
                        zq0 = z_sail_f + 0.01
                        zqt1 = min(zq1 - 0.02, zwt - 0.04)
                        zqt0 = sail_top1
                        if zqt1 - zqt0 < 0.05:
                            zqt1 = zqt0 + 0.05
                        post_mat = "chrome" if is_two_tone_luxury else "plastic_black"
                        b.add(loft([
                            [(sx * (xc_q - 0.040), yc_q - 0.008, zq1 + 0.018), (sx * xc_q, yc_q - 0.008, zq1 - 0.022),
                             (sx * xc_q, yc_q + 0.020, zq1 - 0.022), (sx * (xc_q - 0.040), yc_q + 0.020, zq1 + 0.018)],
                            [(sx * (_roof_x_at(lay, zqt1) - 0.036), _roof_y_at(lay, zqt1) - 0.004, zqt1 + 0.018),
                             (sx * _roof_x_at(lay, zqt1), _roof_y_at(lay, zqt1) - 0.004, zqt1 - 0.022),
                             (sx * _roof_x_at(lay, zqt1), _roof_y_at(lay, zqt1) + 0.012, zqt1 - 0.022),
                             (sx * (_roof_x_at(lay, zqt1) - 0.036), _roof_y_at(lay, zqt1) + 0.012, zqt1 + 0.018)],
                        ]), post_mat, flat=True)
                        q_grid = [
                            [(sx * (xc_q - 0.012), yc_q + 0.006, zq1 - 0.01), (sx * (xs_q - 0.012), ys_q + 0.006, zq0)],
                            [(sx * (_roof_x_at(lay, zqt1) - 0.012), _roof_y_at(lay, zqt1) - 0.012, zqt1 - 0.01),
                             (sx * (_roof_x_at(lay, zqt0) - 0.012), _roof_y_at(lay, zqt0) - 0.012, zqt0)],
                        ]
                        g.add(solid_loft(q_grid, thick=0.008), "glass")
                        _add_quarter_beltline_trim(b, lay, sx, zq1, zq0)

                    if lay["is_fastback"] and not lay["is_open_top"]:
                        c2_fb = _fastback_c2_fn(lay)
                        fb_secs = []
                        for k in range(7):
                            tk = k / 6.0
                            sm = _smoothstep(tk)
                            zf_k = _lerp(z_sail_f, sail_top1, tk)
                            zr_k = _lerp(z_deck, zrr - 0.01, tk)
                            x_in_f = _lerp(xd_q - pw_c, xt1 - pw_c * 0.90, sm)
                            x_out_f = _lerp(xs_q, xt1, sm)
                            x_out_r = _lerp(xd_q, xr_r, sm)
                            x_in_r = _lerp(xd_q - pw_c, xr_r - pw_c * 0.90, sm)
                            yf_in = c2_fb(zf_k)[0] - 0.002
                            yf_out = _lerp(ys_q - 0.006, yt1 - 0.002, sm)
                            yr_in = c2_fb(zr_k)[0] - 0.002
                            yr_out = _lerp(yd_q - 0.006, yr_r - 0.002, sm)
                            fb_secs.append(_chamfered_pillar(
                                (sx * x_in_f, yf_in, zf_k),
                                (sx * x_out_f, yf_out, zf_k),
                                (sx * x_out_r, yr_out, zr_k),
                                (sx * x_in_r, yr_in, zr_k),
                                ch=0.015,
                            ))
                        b.add(loft(fb_secs), sail_mat, tint=sail_tint)
                    else:
                        c_secs = []
                        for k in range(5):
                            tk = k / 4.0
                            sm = _smoothstep(tk)
                            zf_k = _lerp(z_sail_f, sail_top1, tk)
                            zr_k = _lerp(z_deck, zrr - 0.02, tk)
                            x_if = _lerp(xd_q - pw_c, xt1 - pw_c * 0.90, sm)
                            x_of = _lerp(xs_q, xt1, sm)
                            x_or = _lerp(xd_q, xr_r, sm)
                            x_ir = _lerp(xd_q - pw_c, xr_r - pw_c * 0.90, sm)
                            yf = _lerp(ys_q - 0.010, yt1 - 0.002, tk) + 0.006 * sin(tk * pi)
                            yr_s = _lerp(yd_q - 0.010, yr_r - 0.002, tk) + 0.006 * sin(tk * pi)
                            c_secs.append(_chamfered_pillar(
                                (sx * x_if, yf, zf_k),
                                (sx * x_of, yf, zf_k),
                                (sx * x_or, yr_s, zr_k),
                                (sx * x_ir, yr_s, zr_k),
                                ch=0.016,
                            ))
                        b.add(loft(c_secs), sail_mat, tint=sail_tint)

            # Fixed sloped rear windshield nested cleanly INSIDE fastback sails (9-station C2 spline for 911/fastback!)
            if prof["is_911"]:
                rw_grid = []
                for k in range(9):
                    tk = k / 8.0
                    zk = _lerp(z_deck, zrr, tk)
                    xk = _lerp(ap["x_ap_belt"] - 0.022, xr_r - pw_c * 1.02, _smoothstep(tk))
                    yk = _roof_y_at(lay, zk) - 0.005
                    rw_grid.append([(-xk, yk, zk), (0.0, yk + 0.020, zk - 0.010), (xk, yk, zk)])
                g.add(solid_loft(rw_grid, thick=0.008), "glass")
            elif lay["is_fastback"] and not lay["is_open_top"]:
                rw_grid = []
                for k in range(7):
                    tk = k / 6.0
                    zk = _lerp(z_deck, zrr, tk)
                    xk = _lerp(xd_q - pw_c * 0.85, xr_r - pw_c * 0.78, _smoothstep(tk))
                    yk = _roof_y_at(lay, zk) - 0.003
                    rw_grid.append([(-xk, yk, zk), (0.0, yk + 0.016, zk - 0.010), (xk, yk, zk)])
                g.add(solid_loft(rw_grid, thick=0.008), "glass")
            else:
                zm_rw = (z_deck + zrr) * 0.5
                xm_rw = _lerp(xd_q, xr_r, 0.5)
                ym_rw = _lerp(yd_q, yr_r, 0.52) + 0.012
                rw_grid = [
                    [(-xd_q + pw_c * 0.85, yd_q + 0.006, z_deck + 0.01), (0.0, yd_q + 0.022, z_deck - 0.01), (xd_q - pw_c * 0.85, yd_q + 0.006, z_deck + 0.01)],
                    [(-xm_rw + pw_c * 0.82, ym_rw + 0.004, zm_rw), (0.0, ym_rw + 0.020, zm_rw - 0.01), (xm_rw - pw_c * 0.82, ym_rw + 0.004, zm_rw)],
                    [(-xr_r + pw_c * 0.78, yr_r - 0.005, zrr), (0.0, yr_r + 0.014, zrr - 0.015), (xr_r - pw_c * 0.78, yr_r - 0.005, zrr)],
                ]
                g.add(solid_loft(rw_grid, thick=0.008), "glass")

        elif lay["is_jeep_open"] and st.get("canvas_top"):
            # Canvas-top jeep (La Dalat / UAZ Hunter / BJ212): tapered canvas side enclosure + rear window
            z_dp = max(z_rear + 0.05, zrr - 0.03)
            xd_q = _side_section_x(lay, z_dp)[4] - 0.016
            yd_q = _belt_y_at(lay, z_dp)
            yc_q = _belt_y_at(lay, z_q_front)
            xc_q = _side_section_x(lay, z_q_front)[4] - 0.016
            xr_r = _roof_x_at(lay, zrr) - 0.022
            yr_r = _roof_y_at(lay, zrr)
            x_q_top = _roof_x_at(lay, z_q_front) - 0.022
            y_q_top = _roof_y_at(lay, z_q_front)

            for sx in (1, -1):
                z_w1 = z_q_front - 0.12
                z_w0 = z_dp + 0.14
                if z_w1 - z_w0 > 0.14:
                    yb_lo = _lerp(yc_q, yd_q, 0.5)
                    yr_hi = _lerp(y_q_top, yr_r, 0.5)
                    y_w0 = yb_lo + (yr_hi - yb_lo) * 0.24
                    y_w1 = yr_hi - (yr_hi - yb_lo) * 0.24
                    x_w0 = _lerp(xc_q, x_q_top, 0.25)
                    x_w1 = _lerp(xc_q, x_q_top, 0.75)
                    b.add(solid_loft([
                        [(sx * (xc_q - 0.012), yc_q - 0.008, z_q_front), (sx * (xd_q - 0.012), yd_q - 0.008, z_dp - 0.02)],
                        [(sx * x_w0, y_w0, z_q_front), (sx * x_w0, y_w0, z_dp - 0.02)],
                    ], thick=0.018), "canvas")
                    b.add(solid_loft([
                        [(sx * x_w1, y_w1, z_q_front), (sx * x_w1, y_w1, z_dp - 0.02)],
                        [(sx * x_q_top, y_q_top + 0.004, z_q_front), (sx * xr_r, yr_r + 0.004, z_dp - 0.02)],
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
                        [(sx * x_q_top, y_q_top + 0.004, z_q_front), (sx * xr_r, yr_r + 0.004, z_dp - 0.02)],
                    ], thick=0.020), "canvas")
            y_r_lo = max(lay["y_bed_top"], yd_q)
            y_r_hi = yr_r
            y_rw0 = _lerp(y_r_lo, y_r_hi, 0.24)
            y_rw1 = _lerp(y_r_lo, y_r_hi, 0.74)
            x_rw = xr_r * 0.44
            b.add(box(xd_q * 1.90, max(0.08, y_rw0 - y_r_lo + 0.02), 0.024), "canvas", M(0, 0.5 * (y_r_lo + y_rw0), z_dp), flat=True)
            b.add(box(xr_r * 1.90, max(0.08, y_r_hi - y_rw1 + 0.02), 0.024), "canvas", M(0, 0.5 * (y_rw1 + y_r_hi), z_dp), flat=True)
            for sx in (1, -1):
                side_w = max(0.10, xr_r - x_rw)
                b.add(box(side_w, y_rw1 - y_rw0 + 0.02, 0.024), "canvas", M(sx * (x_rw + side_w * 0.5), 0.5 * (y_rw0 + y_rw1), z_dp), flat=True)
            g.add(box(x_rw * 2.0, y_rw1 - y_rw0, 0.008), "glass", M(0, 0.5 * (y_rw0 + y_rw1), z_dp), flat=True)

        elif lay["is_liftback"]:
            # Fastback Liftback & Coupe-SUV: smooth sloped C/D-pillar sails meeting hatch frame with ZERO protruding fins!
            yc_q = _belt_y_at(lay, z_q_front)
            xc_q = _side_section_x(lay, z_q_front)[4] - 0.016
            yr_r = _roof_y_at(lay, zrr)
            xr_r = _roof_x_at(lay, zrr)
            z_hb = ap["z_hatch_belt"]
            xd_b = _side_section_x(lay, z_hb)[4] - 0.016
            yd_b = _belt_y_at(lay, z_hb)
            x_ap_b = ap["x_ap_belt"]
            x_ap_r = ap["x_ap_roof"]

            # Place quarter glass if front of quarter opening is ahead of sloped C/D pillar
            d_w = _clamp((z_q_front - z_hb) * 0.34, 0.16, 0.28)
            z_c_f = z_hb + d_w
            zt_f = min(z_q_front - 0.10, zrr + d_w * 0.50) if (z_q_front - zrr > 0.16) else min(z_q_front - 0.02, zrr + d_w * 0.45)
            yt_f = _roof_y_at(lay, zt_f)
            xt_f = _roof_x_at(lay, zt_f)
            xc_b = _side_section_x(lay, z_c_f)[4] - 0.016
            yc_b = _belt_y_at(lay, z_c_f)

            z_hb_edge = _tail_z_at_x(lay, x_ap_b) + 0.014
            c2_lb = _fastback_c2_fn(lay) if not st.get("coupe_suv") else None
            for sx in (1, -1):
                # 6-station C2 curved C/D-pillar sail blending smoothly down into curved rear quarter contour (ZERO pinch/step!)
                sail_secs = []
                for k in range(6):
                    tk = k / 5.0
                    sm = _smoothstep(tk)
                    zk_f = _lerp(z_c_f, zt_f, tk)
                    zk_in_r = _lerp(z_hb_edge, zrr, tk)
                    xk_in = _lerp(x_ap_b, x_ap_r, sm)
                    xk_of = _lerp(xc_b, xt_f, sm)
                    xk_or = _lerp(xd_b, xr_r, sm)
                    zk_out_r = _lerp(_tail_z_at_x(lay, xd_b) + 0.012, zrr, tk)
                    if c2_lb is not None:
                        yk_f_in = c2_lb(zk_f)[0]
                        yk_r_in = c2_lb(zk_in_r)[0]
                        yk_f_out = _lerp(yc_b, yt_f + 0.002, sm)
                        yk_r_out = _lerp(yd_b, yr_r + 0.002, sm)
                    else:
                        arc_b = 0.016 * sin(tk * pi)
                        yk_f_in = _lerp(yc_b - 0.002, yt_f + 0.002, tk) + arc_b
                        yk_r_in = _lerp(yd_b - 0.002, yr_r + 0.002, tk) + arc_b
                        yk_f_out, yk_r_out = yk_f_in, yk_r_in
                    sail_secs.append(_chamfered_pillar(
                        (sx * xk_in, yk_f_in, zk_f),
                        (sx * xk_of, yk_f_out, zk_f),
                        (sx * xk_or, yk_r_out, zk_out_r),
                        (sx * xk_in, yk_r_in, zk_in_r),
                        ch=0.015,
                    ))
                b.add(loft(sail_secs), "paint", tint=1)
                if z_q_front - z_c_f > 0.10:
                    zq1, zq0 = z_q_front, z_c_f + 0.01
                    zqt1 = min(zq1 - 0.02, zwt - 0.04)
                    if zqt1 - zt_f < 0.05:
                        zqt1 = zt_f + 0.05
                    # Thin C-post separating rear door and quarter window
                    b.add(loft([
                        [(sx * (xc_q - 0.038), yc_q - 0.008, zq1 + 0.012), (sx * xc_q, yc_q - 0.008, zq1 - 0.018),
                         (sx * xc_q, yc_q + 0.018, zq1 - 0.018), (sx * (xc_q - 0.038), yc_q + 0.018, zq1 + 0.012)],
                        [(sx * (_roof_x_at(lay, zqt1) - 0.036), _roof_y_at(lay, zqt1) - 0.004, zqt1 + 0.012),
                         (sx * _roof_x_at(lay, zqt1), _roof_y_at(lay, zqt1) - 0.004, zqt1 - 0.018),
                         (sx * _roof_x_at(lay, zqt1), _roof_y_at(lay, zqt1) + 0.012, zqt1 - 0.018),
                         (sx * (_roof_x_at(lay, zqt1) - 0.036), _roof_y_at(lay, zqt1) + 0.012, zqt1 + 0.012)],
                    ]), "plastic_black" if prof["c_pillar"] == "floating_black" else "paint", tint=(0 if prof["c_pillar"] == "floating_black" else 1))
                    q_grid = [
                        [(sx * (xc_q - 0.012), yc_q + 0.008, zq1 - 0.01), (sx * (xc_b - 0.012), yc_b + 0.008, zq0)],
                        [(sx * (_roof_x_at(lay, zqt1) - 0.012), _roof_y_at(lay, zqt1) - 0.012, zqt1 - 0.01), (sx * (xt_f - 0.012), yt_f - 0.012, zt_f)],
                    ]
                    g.add(solid_loft(q_grid, thick=0.008), "glass")
                    _add_quarter_beltline_trim(b, lay, sx, zq1 - 0.01, zq0)
                    if prof["c_pillar"] == "floating_black":
                        # Flush floating-roof garnish strip tucked cleanly inside beltline-to-C-pillar crease
                        b.add(solid_loft([
                            [(sx * (xc_b - 0.012), yc_b + 0.008, z_c_f), (sx * (xc_b - 0.012), yc_b + 0.008, z_c_f - 0.08)],
                            [(sx * (xt_f - 0.012), yt_f - 0.008, zt_f), (sx * (xt_f - 0.012), yt_f - 0.008, zt_f - 0.08)],
                        ], thick=0.012), "plastic_black")
                # Seal side walls between z_hb and z_rear if z_hb > z_rear + 0.02
                if z_hb - z_rear > 0.02:
                    zs_tail = _z_samples(z_hb, z_rear, lay)
                    b.add(solid_loft([
                        [(sx * x_ap_b, ap["y_sill_rear"] - 0.01, zz) for zz in zs_tail],
                        [(sx * x_ap_b, _belt_y_at(lay, zz), zz) for zz in zs_tail],
                    ], thick=0.026), "paint", tint=1)

        else:
            # Hatch / SUV / MPV / Van / Mini-SUV: Watertight D-pillar corner jamb matching `_rear_aperture(lay)`!
            yc_q = _belt_y_at(lay, z_q_front)
            xc_q = _side_section_x(lay, z_q_front)[4] - 0.016
            yr_r = _roof_y_at(lay, zrr)
            xr_r = _roof_x_at(lay, zrr)
            z_hb = ap["z_hatch_belt"]
            xd_b = ap["xd_q"]
            yd_b = ap["y_belt_r"]
            x_ap_b = ap["x_ap_belt"]
            x_ap_r = ap["x_ap_roof"]
            z_rear_b = z_hb if lay["trunk"] == "hatch" else _tail_z_at_x(lay, xd_b)
            z_rear_r = zrr

            d_w = 0.24 if body in ("mini_suv", "hatch") else 0.19
            z_d_f = min(z_q_front - 0.04, z_rear_b + d_w)
            zt1 = min(z_q_front - 0.04, zrr + d_w * 0.72)
            yt1 = _roof_y_at(lay, zt1)
            xt1 = _roof_x_at(lay, zt1)
            xd_f = _side_section_x(lay, z_d_f)[4] - 0.016
            yd_f = _belt_y_at(lay, z_d_f)
            dp_mat = "plastic_black" if prof["c_pillar"] == "floating_black" else "paint"
            dp_tint = 0 if dp_mat == "plastic_black" else 1

            for sx in (1, -1):
                # True 5-station chamfered 3D corner D-pillar connecting side profile smoothly to rear hatch/barn aperture flange!
                dp_secs = []
                for k in range(5):
                    tk = k / 4.0
                    sm = _smoothstep(tk)
                    zf_k = _lerp(z_d_f, zt1, tk)
                    zr_k = _lerp(z_rear_b, z_rear_r, tk)
                    x_if = _lerp(x_ap_b, x_ap_r, sm)
                    x_of = _lerp(xd_f, xt1, sm)
                    x_or = _lerp(xd_b, xr_r, sm)
                    yf = _lerp(yd_f - 0.010, yt1 - 0.004, tk) + 0.005 * sin(tk * pi)
                    yr_k = _lerp(yd_b - 0.010, yr_r - 0.004, tk) + 0.005 * sin(tk * pi)
                    dp_secs.append(_chamfered_pillar(
                        (sx * x_if, yf, zf_k),
                        (sx * x_of, yf, zf_k),
                        (sx * x_or, yr_k, zr_k),
                        (sx * x_if, yr_k, zr_k),
                        ch=0.016,
                    ))
                b.add(loft(dp_secs), dp_mat, tint=dp_tint)

                # Quarter glass + sculpted C-pillar post between rear door trailing edge and D-pillar
                if z_q_front - z_d_f > 0.10:
                    zc_p = z_q_front - 0.065
                    xc_pt = _roof_x_at(lay, zc_p)
                    yc_pt = _roof_y_at(lay, zc_p)
                    b.add(loft([
                        [(sx * (xc_q - 0.042), yc_q - 0.008, z_q_front + 0.005), (sx * xc_q, yc_q - 0.008, zc_p),
                         (sx * xc_q, yc_q + 0.020, zc_p), (sx * (xc_q - 0.042), yc_q + 0.020, z_q_front + 0.005)],
                        [(sx * (xc_pt - 0.040), yc_pt - 0.004, z_q_front + 0.005), (sx * xc_pt, yc_pt - 0.004, zc_p),
                         (sx * xc_pt, yc_pt + 0.012, zc_p), (sx * (xc_pt - 0.040), yc_pt + 0.012, z_q_front + 0.005)],
                    ]), "plastic_black" if prof["c_pillar"] == "floating_black" else "paint", tint=(0 if prof["c_pillar"] == "floating_black" else 1))
                    zq1 = zc_p + 0.010
                    zq0 = z_d_f - 0.01
                    if zq1 - zq0 > 0.07:
                        zqt1 = min(zq1 - 0.01, zt1 + (zq1 - zq0) * 0.90)
                        if zqt1 - zt1 < 0.04:
                            zqt1 = zt1 + 0.04
                        q_grid = [
                            [(sx * (xc_q - 0.012), yc_q + 0.010, zq1), (sx * (xd_f - 0.012), yd_f + 0.010, zq0)],
                            [(sx * (_roof_x_at(lay, zqt1) - 0.012), _roof_y_at(lay, zqt1) - rb - 0.014, zqt1),
                             (sx * (xt1 - 0.012), yt1 - rb - 0.014, zt1)],
                        ]
                        q_mat = "paint" if st.get("panel_van") else "glass"
                        (b if q_mat == "paint" else g).add(solid_loft(q_grid, thick=0.012 if q_mat == "paint" else 0.008), q_mat, tint=1 if q_mat == "paint" else 0)
                        if q_mat == "glass":
                            _add_quarter_beltline_trim(b, lay, sx, zq1, zq0)
                    if prof["c_pillar"] == "hofmeister":
                        # BMW signature Hofmeister kink triangular lower corner bezel
                        b.add(box(0.020, 0.095, 0.095), "chrome", M(sx * (xd_f - 0.005), yd_f + 0.045, z_d_f + 0.02, 0.55), flat=True)

    # 6. Rear Quarter Panels, Watertight Rear Corner Jambs, Rear Bumper & Hollow Trunk/Bed/Engine Bay
    z_q_start = lay["z_door_end"] - gap
    flap_spec = _pick_fuel_or_ev_flap(lay)
    if z_q_start - z_rear > 0.08:
        extra_q_zs = [flap_spec[2] - 0.055, flap_spec[2], flap_spec[2] + 0.055] if flap_spec[0] == "r" else []
        huracan_scoop = None
        if prof["is_huracan"] and z_q_start - (zr + ar * 1.05) > 0.24:
            s_zf = z_q_start - 0.04
            s_zr = max(zr + ar * 1.04, s_zf - 0.44)
            s_y0 = y_door0 + 0.055
            s_y1 = _belt_y_at(lay, 0.5 * (s_zf + s_zr)) - 0.032
            huracan_scoop = (s_zf, s_zr, s_y0, s_y1, 0.052)
            extra_q_zs.extend([s_zf + 0.015, s_zf, _lerp(s_zf, s_zr, 0.35), _lerp(s_zf, s_zr, 0.70), s_zr + 0.028, s_zr, s_zr - 0.030, s_zr - 0.060])
        zs_q = _z_samples(z_q_start, z_rear, lay, extra_zs=extra_q_zs or None)
        z_r_wrap_911 = min(z_rear + 0.18, zr - ar * 0.96)
        rear_warp_911 = (
            lambda ax, py, z: z if z >= z_r_wrap_911 else _lerp(z_r_wrap_911, max(z_rear, _tail_z_at_x(lay, ax) + 0.018), _clamp((z_r_wrap_911 - z) / max(0.05, z_r_wrap_911 - z_rear), 0.0, 1.0))
        ) if prof["is_911"] else None
        for sx in (1, -1):
            b.add(
                _make_side_panel(
                    lay, sx, zs_q,
                    lambda z: max(h0 + (0.055 if z < zr - ar * 0.85 else 0.0), _arch_y(lay, z)),
                    lambda z: _belt_y_at(lay, z),
                    thick=0.064 if body in ("pickup", "cabover_truck") else 0.055,
                    front_z_warp=rear_warp_911,
                    side_scoop=huracan_scoop,
                ),
                "paint", tint=1,
            )
            if huracan_scoop is not None:
                # Deep matte radiator backing & horizontal carbon intake vane inside seamless carved Huracan side pocket
                s_zf, s_zr, s_y0, s_y1, s_depth = huracan_scoop
                s_zm = 0.5 * (s_zf + s_zr)
                s_ym = 0.5 * (s_y0 + s_y1)
                x_pk_wall = _surface_x_at(lay, s_zr + 0.04, s_ym) - s_depth * 0.88
                b.add(hs_bevel(box(0.014, max(0.09, (s_y1 - s_y0) * 0.68), max(0.14, (s_zf - s_zr) * 0.64)), 0.004, 1), "#0b0d10", M(sx * x_pk_wall, s_ym, s_zm - 0.03, 0, sx * -0.10))
                x_vane_out = _surface_x_at(lay, s_zm, s_ym) - 0.006
                b.add(hs_bevel(box(s_depth * 0.88, 0.014, max(0.16, (s_zf - s_zr) * 0.78)), 0.004, 1), "chrome_dark", M(sx * (x_vane_out - s_depth * 0.44), s_ym, s_zm - 0.01, -0.06, 0, 0))
            if prof["is_vf3"]:
                # VF3 matte-black rear bumper side wrap (full corner height down to h0 + 0.02 so zero body color peeks underneath)
                zs_rb3 = _z_samples(min(z_q_start, zr - ar * 0.72), z_rear, lay)
                if len(zs_rb3) >= 2 and zs_rb3[0] - zs_rb3[-1] > 0.05:
                    b.add(_make_side_panel(lay, sx, zs_rb3, lambda z: h0 + 0.02, lambda z: h0 + 0.25, thick=0.064), "plastic_black")
            if prof["is_corrugated"]:
                _add_corrugated_ribs(b, lay, z_rear + 0.06, z_q_start - 0.04, lay["rw"] + 0.12, _belt_y_at(lay, z_rear) - 0.02, sx)
            zs_in_tr = [z_q_start - 0.04, _lerp(z_q_start - 0.04, z_rear + 0.04, 0.5), z_rear + 0.04]
            if zs_in_tr[0] - zs_in_tr[-1] > 0.06:
                b.add(solid_loft([
                    [(sx * x_trunk_half, lay["y_bed_floor"], zz) for zz in zs_in_tr],
                    [(sx * x_trunk_half, max(lay["y_bed_floor"] + 0.14, min(lay["y_belt"], _belt_y_at(lay, zz)) - 0.032), zz) for zz in zs_in_tr],
                ], thick=0.028), "plastic_black" if body in ("pickup", "cabover_truck") else "carpet", flat=True)

            # Rear corner vertical fascia jambs closing [x_ap_belt .. xd_q] from y_sill_rear up to y_belt_r (ZERO corner voids!)
            if lay["trunk"] != "decklid":
                x_c_in = ap["x_ap_belt"]
                x_c_out = ap["xd_q"]
                xs_c = [sx * _lerp(x_c_in, x_c_out, k / 2.0) for k in range(3)]
                y_c_lo = ap["y_sill_rear"] - 0.015
                y_c_hi = ap["y_belt_r"] + 0.008
                if y_c_hi > y_c_lo + 0.03:
                    b.add(solid_loft([
                        [(x, y_c_lo, _tail_z_at_x(lay, x) + 0.012) for x in xs_c],
                        [(x, y_c_hi, _tail_z_at_x(lay, x) + 0.012) for x in xs_c],
                    ], thick=0.034), "paint", tint=1)
            elif not lay["is_mid_engine"]:
                # Flush painted rear quarter deck shoulders filling [x_ap_belt .. xd_q] next to decklid (C2 seamless on fastbacks!)
                z_d1 = lay["z_cab_back"]
                z_d0 = z_rear + 0.01
                if z_d1 - z_d0 > 0.04:
                    use_c2_sh = bool(prof["is_911"] or (lay["is_fastback"] and not lay["is_open_top"]))
                    zs_sh = [_lerp(z_d1, z_d0, k / 6.0) for k in range(7)] if use_c2_sh else _z_samples(z_d1, z_d0, lay)
                    c2_sh = _fastback_c2_fn(lay) if use_c2_sh else None
                    if use_c2_sh:
                        sh_grid = [
                            [(sx * ap["x_ap_belt"], c2_sh(zz)[0] + 0.004, zz) for zz in zs_sh],
                            [(sx * _lerp(ap["x_ap_belt"], _side_section_x(lay, zz)[4] - 0.016, 0.56), _lerp(c2_sh(zz)[0] + 0.004, _belt_y_at(lay, zz), 0.44) + 0.006, zz) for zz in zs_sh],
                            [(sx * (_side_section_x(lay, zz)[4] - 0.016), _belt_y_at(lay, zz), zz) for zz in zs_sh],
                        ]
                    else:
                        sh_grid = [
                            [(sx * ap["x_ap_belt"], _belt_y_at(lay, zz), zz) for zz in zs_sh],
                            [(sx * (_side_section_x(lay, zz)[4] - 0.016), _belt_y_at(lay, zz), zz) for zz in zs_sh],
                        ]
                    b.add(solid_loft(sh_grid, thick=0.030), "paint", tint=1)
                    y_in_cap = (c2_sh(z_d0)[0] - 0.002) if c2_sh else (ap["y_belt_r"] + 0.005)
                    b.add(solid_loft([
                        [(sx * _lerp(ap["x_ap_belt"], ap["xd_q"], k / 2.0), ap["y_belt_r"] - 0.11, _tail_z_at_x(lay, sx * _lerp(ap["x_ap_belt"], ap["xd_q"], k / 2.0)) + 0.012) for k in range(3)],
                        [(sx * _lerp(ap["x_ap_belt"], ap["xd_q"], k / 2.0), _lerp(y_in_cap, ap["y_belt_r"] + 0.005, k / 2.0), _tail_z_at_x(lay, sx * _lerp(ap["x_ap_belt"], ap["xd_q"], k / 2.0)) + 0.012) for k in range(3)],
                    ], thick=0.032), "paint", tint=1)
        _build_fuel_or_ev_flap(b, lay, flap_spec)

        for sx in (1, -1):
            _add_door_shutline_seal(b, lay, sx, lay["z_door_end"], w_z=0.009, recess=0.0070)

    # Hollow trunk floor / corrugated pickup bed / mid-engine V8/V10 engine bay
    z_cargo_front = lay["z_cab_back"] if body in ("pickup", "cabover_truck") else (
        lay["z_trunk_hinge"] if (lay["is_open_top"] or lay["is_mid_engine"]) else (lay["rear_z"] - 0.16 if lay["rear_z"] is not None else lay["seat_z"] - 0.28)
    )
    cargo_len = max(0.24, z_cargo_front - (z_rear + 0.04))
    z_cargo_ctr = (z_cargo_front + z_rear + 0.04) * 0.5
    if body in ("pickup", "cabover_truck"):
        it.add(box(x_trunk_half * 2.02, 0.040, cargo_len), "plastic_black", M(0, lay["y_bed_floor"] - 0.020, z_cargo_ctr), flat=True)
        for rx in (-0.36, -0.18, 0.0, 0.18, 0.36):
            it.add(box(0.026, 0.014, cargo_len * 0.92), "steel_dark", M(rx * x_trunk_half * 1.7, lay["y_bed_floor"] + 0.006, z_cargo_ctr), flat=True)
        if body == "pickup" and not st.get("cabover_mini"):
            zb_bar = z_cargo_front - 0.05
            bx_wall = _side_section_x(lay, zb_bar)[4] - 0.045
            if lay["id"] in ("car_ford_ranger", "car_vw_amarok"):
                # Wildtrak sports rollbar on Ranger & Amarok
                for sx in (1, -1):
                    b.add(sweep([
                        (sx * bx_wall, lay["y_bed_top"], zb_bar),
                        (sx * (bx_wall - 0.06), lay["y_roof"] - 0.04, zb_bar - 0.04),
                        (sx * bx_wall, lay["y_bed_top"], zb_bar - 0.36),
                    ], 0.024, 6), "steel_dark")
                b.add(box((bx_wall - 0.06) * 2.0, 0.032, 0.042), "steel_dark", M(0, lay["y_roof"] - 0.04, zb_bar - 0.04), flat=True)
            else:
                # Utility workhorse pickups get clean bed lip trim
                b.add(box(bx_wall * 1.98, 0.022, 0.050), "plastic_black", M(0, lay["y_bed_top"] + 0.012, zb_bar), flat=True)
    elif lay["is_mid_engine"]:
        ey = lay["y_bed_floor"] + 0.05
        it.add(box(x_trunk_half * 1.98, 0.040, cargo_len), "steel_dark", M(0, ey - 0.03, z_cargo_ctr), flat=True)
        it.add(hs_bevel(box(0.36, 0.14, cargo_len * 0.62), 0.012, 2), "alu", M(0, ey + 0.06, z_cargo_ctr + 0.04))
        for sx in (1, -1):
            it.add(box(0.11, 0.09, cargo_len * 0.56), "plastic_red", M(sx * 0.22, ey + 0.04, z_cargo_ctr + 0.04), flat=True)
            it.add(sweep([(sx * 0.32, ey + 0.12, z_cargo_front - 0.05), (-sx * 0.32, ey + 0.12, z_rear + 0.15)], 0.012, 6), "steel_dark")
    else:
        it.add(box(x_trunk_half * 2.02, 0.036, cargo_len), "carpet", M(0, lay["y_bed_floor"] - 0.018, z_cargo_ctr), flat=True)

    if lay["is_open_top"] and lay["z_cab_back"] > lay["z_trunk_hinge"] + 0.05:
        z_t1 = lay["z_cab_back"] + 0.02
        z_t0 = lay["z_trunk_hinge"] + 0.012
        zt_pts = [z_t1 - k * (z_t1 - z_t0) / 3.0 for k in range(4)]
        ton_grid = []
        for zz in zt_pts:
            xt = _side_section_x(lay, zz)[4] - 0.018
            yt = _belt_y_at(lay, zz)
            ton_grid.append([(-xt, yt, zz), (0.0, yt + 0.014, zz), (xt, yt, zz)])
        b.add(solid_loft(ton_grid, thick=0.030), "paint", tint=1)
        b.add(box(_side_section_x(lay, z_t1)[4] * 1.92, max(0.10, _belt_y_at(lay, z_t1) - lay["y_bed_floor"]), 0.036),
              "leather_black", M(0, (lay["y_bed_floor"] + _belt_y_at(lay, z_t1)) * 0.5, z_t1), flat=True)

    # Curved wrap-around Rear Bumper with Recessed Trapezoidal License-Plate Tub & Dual Upper Plate-Lamp Lenses
    nx_pts = [-1.0, -0.72, -0.38, 0.0, 0.38, 0.72, 1.0]
    xr0, xr1, xr2, xr3, xr4 = _side_section_x(lay, z_rear)
    y_sill_rear = ap["y_sill_rear"]
    is_exotic_sport = bool(prof["is_911"] or body == "supercar")
    is_tuck_sport = lay["id"] in ("car_merc_amg_gt", "car_ford_mustang", "car_chevy_camaro", "car_audi_a7")
    z_rb_bot = 0.145 if prof["is_911"] else (0.118 if body == "supercar" else (0.064 if is_tuck_sport else 0.028))
    z_rb_mid = 0.048 if prof["is_911"] else (0.030 if body == "supercar" else (0.018 if is_tuck_sport else 0.014))

    y_rb_bot = h0 + 0.060
    y_tub_bot = h0 + (0.132 if st.get("chrome_bumper") else 0.114 if body == "pickup" else 0.106)
    y_tub_top = min(y_sill_rear - 0.012, y_tub_bot + 0.208)
    y_tub_in_top = y_tub_top - 0.018
    y_tub_in_bot = y_tub_bot + 0.015
    pr_h = min(0.165, max(0.135, (y_tub_top - y_tub_bot) - 0.040))
    pr_y = 0.5 * (y_tub_in_bot + y_tub_in_top) - 0.005
    tub_depth = 0.015 if lay["is_boxy"] else 0.019

    def _rb_z_off(lvl_t):
        return _lerp(z_rb_bot, z_rb_mid, lvl_t / 0.45) if lvl_t <= 0.45 else _lerp(z_rb_mid, 0.022, (lvl_t - 0.45) / 0.55)

    def _rb_x_lvl(py):
        return max(0.30, _flank_x_at_y(lay, z_rear, py) - 0.006)

    rb_rows = (
        (y_sill_rear, 0.212, False),
        (y_tub_top, 0.212, False),
        (y_tub_in_top, 0.212, True),
        (y_tub_in_bot, 0.180, True),
        (y_tub_bot, 0.180, False),
        (y_rb_bot, 0.180, False),
    )
    rb_grid = []
    for py, w_in, is_recess_row in rb_rows:
        lvl_t = _clamp((py - y_rb_bot) / max(0.05, y_sill_rear - y_rb_bot), 0.0, 1.0)
        x_edge = _rb_x_lvl(py)
        z_off = _rb_z_off(lvl_t)
        w_out = min(x_edge - 0.06, w_in + 0.030)
        x_mid_out = 0.5 * (x_edge + w_out)
        xs_row = [-x_edge, -x_mid_out, -w_out, -w_in, -w_in * 0.48, 0.0, w_in * 0.48, w_in, w_out, x_mid_out, x_edge]
        row = []
        for idx_c, px in enumerate(xs_row):
            in_pocket = is_recess_row and (3 <= idx_c <= 7)
            pz = _tail_z_at_x(lay, px) + z_off + (tub_depth if in_pocket else 0.0)
            row.append((px, py, pz))
        rb_grid.append(row)
    b.add(solid_loft(rb_grid, thick=0.022), "plastic_black" if prof["is_vf3"] else "paint", tint=(0 if prof["is_vf3"] else 1))

    # Recessed plate carrier pad + overhanging trunk-lid release grip lip + twin plate-lamp pods above rear plate
    lvl_pr = _clamp((pr_y - y_rb_bot) / max(0.05, y_sill_rear - y_rb_bot), 0.0, 1.0)
    z_tub_face = _tail_z_at_x(lay, 0.0) + _rb_z_off(lvl_pr) + tub_depth - 0.011
    b.add(hs_bevel(box(0.340, pr_h + 0.008, 0.007), 0.002, 1), "#141820" if prof["is_vf3"] else "plastic_black", M(0, pr_y, z_tub_face - 0.003))
    B.plate("R", (0.0, pr_y, z_tub_face - 0.007), rot=(0.0, pi, 0.0), size=(0.33, pr_h))

    lvl_top = _clamp((y_tub_top - y_rb_bot) / max(0.05, y_sill_rear - y_rb_bot), 0.0, 1.0)
    z_off_top = _rb_z_off(lvl_top)
    brow_over = 0.004 if body == "pickup" else 0.012
    brow_xs = [-0.175, -0.090, 0.0, 0.090, 0.175]
    brow_mat = "plastic_black" if (prof["is_vf3"] or body == "pickup") else "paint"
    brow_tint = 0 if brow_mat == "plastic_black" else 1
    b.add(solid_loft([
        [(px, y_tub_top + 0.001, _tail_z_at_x(lay, px) + z_off_top + tub_depth * 0.65) for px in brow_xs],
        [(px, y_tub_top + 0.001, _tail_z_at_x(lay, px) + z_off_top - 0.011 - brow_over) for px in brow_xs],
    ], thick=0.010), brow_mat, tint=brow_tint)
    z_rec_c = _tail_z_at_x(lay, 0.0) + z_off_top - 0.011 - brow_over * 0.35
    b.add(box(0.140, 0.011, 0.018), "#07090d", M(0.0, y_tub_top - 0.009, z_rec_c), flat=True)
    b.add(hs_bevel(box(0.090, 0.007, 0.012), 0.002, 1), "rubber", M(0.0, y_tub_top - 0.011, z_rec_c - 0.003))
    b.add(cyl(0.0065, 0.0065, 0.009, 8), "chrome_dark", M(0.046, y_tub_top - 0.012, z_rec_c - 0.004, pi / 2 + 0.42, 0.0, 0.0))
    b.add(cyl(0.0042, 0.0042, 0.010, 8), "#101824", M(0.046, y_tub_top - 0.012, z_rec_c - 0.005, pi / 2 + 0.42, 0.0, 0.0))
    for lx_p in (-0.104, 0.104):
        z_pod = _tail_z_at_x(lay, lx_p) + z_off_top - 0.011 - brow_over * 0.40
        lm_m = M(lx_p, y_tub_top - 0.010, z_pod, -0.45, -_tail_yaw_at_x(lay, lx_p), 0.0)
        b.add(hs_bevel(box(0.036, 0.013, 0.022), 0.0025, 1), "plastic_black", lm_m)
        b.add(box(0.028, 0.008, 0.016), "chrome_dark", lm_m @ M(0, -0.003, -0.002), flat=True)
        b.add(box(0.024, 0.008, 0.014), "glass_lamp", lm_m @ M(0, -0.005, -0.004), flat=True)

    if lay["trunk"] == "decklid" and not lay["is_mid_engine"]:
        use_c2_val = bool((prof["is_911"] or lay["is_fastback"]) and not lay["is_open_top"])
        c2_val = _fastback_c2_fn(lay) if use_c2_val else None
        y_lip_bot = (c2_val(z_rear)[0] - (0.018 if prof["is_911"] else 0.068)) if c2_val else (_belt_y_at(lay, z_rear) - 0.095)
        if y_lip_bot > y_sill_rear + 0.02:
            val_grid = [
                [((xr4 - 0.018) * fx, y_sill_rear - 0.01, _tail_z_at_x(lay, (xr4 - 0.018) * fx) + 0.020) for fx in nx_pts],
                [((xr4 - 0.018) * fx, y_lip_bot, _tail_z_at_x(lay, (xr4 - 0.018) * fx) + 0.018) for fx in nx_pts],
            ]
            b.add(solid_loft(val_grid, thick=0.028), "paint", tint=1)

    if st.get("chrome_bumper"):
        rbump_grid = [
            [((xr0 - 0.022) * fx, h0 + 0.044, _tail_z_at_x(lay, (xr0 - 0.022) * fx) - 0.016) for fx in nx_pts],
            [((xr1 - 0.022) * fx, h0 + 0.125, _tail_z_at_x(lay, (xr1 - 0.022) * fx) - 0.018) for fx in nx_pts],
        ]
        b.add(solid_loft(rbump_grid, thick=0.028), "chrome")
    elif body == "pickup":
        for sx in (1, -1):
            b.add(hs_bevel(box(W * 0.28, 0.092, 0.065), 0.008, 2), "plastic_black", M(sx * W * 0.30, h0 + 0.092, _tail_z_at_x(lay, sx * W * 0.30) - 0.004))
        b.add(hs_bevel(box(W * 0.34, 0.068, 0.056), 0.006, 2), "steel_dark", M(0.0, h0 + 0.072, _tail_z_at_x(lay, 0.0) + 0.004))
    else:
        # Full-width tucked lower valance + sculpted center diffuser / heat-extractor vents / SUV skid insert
        z_v_lo = 0.132 if prof["is_911"] else (0.100 if body == "supercar" else (0.046 if is_tuck_sport else 0.008))
        z_v_hi = 0.092 if prof["is_911"] else (0.068 if body == "supercar" else (0.024 if is_tuck_sport else 0.002))
        rbump_grid = [
            [((xr0 - 0.022) * fx, h0 + 0.036, _tail_z_at_x(lay, (xr0 - 0.022) * fx) + z_v_lo) for fx in nx_pts],
            [((xr1 - 0.022) * fx, h0 + 0.112, _tail_z_at_x(lay, (xr1 - 0.022) * fx) + z_v_hi) for fx in nx_pts],
        ]
        b.add(solid_loft(rbump_grid, thick=0.028), "plastic_black")
        if is_exotic_sport or is_tuck_sport:
            # Twin outer rear heat-extractor mesh vents flanking center license plate pocket
            y_vt0 = max(h0 + 0.13, y_sill_rear - 0.075)
            y_vt1 = max(y_vt0 + 0.034, y_sill_rear - 0.020)
            z_vt_off = 0.012 if is_exotic_sport else 0.006
            for sx in (1, -1):
                xs_vt = [sx * _lerp(max(0.258, W * 0.19), W * 0.38, k / 2.0) for k in range(3)]
                b.add(solid_loft([
                    [(px, y_vt0, _tail_z_at_x(lay, px) + z_vt_off) for px in xs_vt],
                    [(px, y_vt1, _tail_z_at_x(lay, px) + z_vt_off - 0.002) for px in xs_vt],
                ], thick=0.016), "#101216")
        if prof["is_sport_trim"] or prof["rear_diffuser"] or is_exotic_sport or is_tuck_sport or lay["id"] in ("car_mazda_3", "car_honda_civic", "car_kia_k3", "car_kia_k5"):
            df_w = W * 0.62
            df_xs = [df_w * 0.5 * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
            b.add(solid_loft([
                [(px, h0 + 0.034, _tail_z_at_x(lay, px) + z_v_lo - 0.002) for px in df_xs],
                [(px, h0 + 0.098, _tail_z_at_x(lay, px) + z_v_hi - 0.006) for px in df_xs],
            ], thick=0.024), "plastic_black")
            fin_offs = (-0.21, -0.10, 0.0, 0.10, 0.21) if (body == "supercar" or prof["is_911"] or prof["rear_diffuser"]) else (-0.16, -0.055, 0.055, 0.16)
            fin_mat = "chrome_dark" if prof["is_sport_trim"] else "plastic_black"
            for dx_f in fin_offs:
                z_base_f = _tail_z_at_x(lay, dx_f)
                # Sloped diffuser strake fin tucked strictly flush inside lower bumper valance (zero overhanging fin tip!)
                z_f_lo = z_base_f + z_v_lo - 0.002
                z_f_hi = z_base_f + z_v_hi - 0.006
                y_f_lo = h0 + 0.042
                y_f_hi = h0 + 0.094
                tip_out = 0.011 if prof["is_911"] else 0.014
                fin_sec_f = [
                    (dx_f - 0.006, y_f_lo, z_f_lo + 0.018),
                    (dx_f + 0.006, y_f_lo, z_f_lo + 0.018),
                    (dx_f + 0.004, y_f_lo, z_f_lo - tip_out),
                    (dx_f - 0.004, y_f_lo, z_f_lo - tip_out),
                ]
                fin_sec_t = [
                    (dx_f - 0.006, y_f_hi, z_f_hi + 0.018),
                    (dx_f + 0.006, y_f_hi, z_f_hi + 0.018),
                    (dx_f + 0.004, y_f_hi, z_f_hi - tip_out * 0.65),
                    (dx_f - 0.004, y_f_hi, z_f_hi - tip_out * 0.65),
                ]
                b.add(loft([fin_sec_f, fin_sec_t], caps=True), fin_mat)
        elif prof["is_suv_trim"]:
            sk_r_w = W * 0.26
            sk_r_xs = [sk_r_w * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
            sk_r_mat = "steel_dark" if prof["is_vf3"] else "alu"
            b.add(solid_loft([
                [(px, h0 + 0.038, _tail_z_at_x(lay, px) + 0.004) for px in sk_r_xs],
                [(px, h0 + 0.096, _tail_z_at_x(lay, px) - 0.010) for px in sk_r_xs],
            ], thick=0.018), sk_r_mat)
            for dx_f in (-0.15, 0.0, 0.15):
                b.add(box(0.014, 0.048, 0.032), "plastic_black", M(dx_f, h0 + 0.062, _tail_z_at_x(lay, dx_f) - 0.010), flat=True)

    # Rear bumper flush parking sensor rings + tow-hook cap recess (strictly clear outside trapezoidal plate tub!)
    r_lid_mat = "steel_dark" if (prof["is_vf3"] or body == "pickup" or st.get("chrome_bumper") or lay["is_jeep_open"]) else "paint"
    r_lid_tint = 0 if r_lid_mat != "paint" else 1
    y_pdc_r = (h0 + 0.105) if body == "pickup" else _clamp(h0 + 0.180, h0 + 0.150, y_sill_rear - 0.055)
    dy_rb = max(0.05, y_sill_rear - (h0 + 0.060))
    t_rb = _clamp((y_pdc_r - (h0 + 0.060)) / dy_rb, 0.0, 1.0)
    z_off_rb = _lerp(z_rb_bot, z_rb_mid, t_rb / 0.45) if t_rb <= 0.45 else _lerp(z_rb_mid, 0.022, (t_rb - 0.45) / 0.55)
    dz_dy_r = ((z_rb_mid - z_rb_bot) / (0.45 * dy_rb)) if t_rb <= 0.45 else ((0.022 - z_rb_mid) / (0.55 * dy_rb))
    pitch_rb = atan2(dz_dy_r, 1.0) if body != "pickup" else 0.0
    for sx in (1, -1):
        for frac in (0.27, 0.39):
            px_r = sx * (W * frac if body == "pickup" else _clamp(W * frac, 0.275 if frac < 0.32 else 0.0, xr3 - 0.058))
            pz_r = (_tail_z_at_x(lay, sx * W * 0.30) - 0.037) if body == "pickup" else (_tail_z_at_x(lay, px_r) + z_off_rb - 0.014)
            ryaw_r = 0.0 if body == "pickup" else -_tail_yaw_at_x(lay, px_r)
            if not prof["is_vintage"] and not st.get("chrome_bumper") and not lay["is_jeep_open"]:
                _add_bumper_pdc_sensor(b, (px_r, y_pdc_r, pz_r), pitch_rb, ryaw_r, r_lid_mat, r_lid_tint, rear=True)
    x_th_r = -(W * 0.32 if body == "pickup" else _clamp(W * 0.325, 0.310, max(0.315, xr3 - 0.072)))
    z_th_r = (_tail_z_at_x(lay, -W * 0.32) - 0.037) if body == "pickup" else (_tail_z_at_x(lay, x_th_r) + z_off_rb - 0.014)
    ryaw_th = 0.0 if body == "pickup" else -_tail_yaw_at_x(lay, x_th_r)
    _add_bumper_tow_cap(b, (x_th_r, y_pdc_r, z_th_r), pitch_rb, ryaw_th, "chrome" if st.get("chrome_bumper") else r_lid_mat, 0 if st.get("chrome_bumper") else r_lid_tint, rear=True)

    return b, g, it


# ---------------------------------------------------------------------------
# Articulated Doors (hinged / coach / slide / dihedral scissor) & Trunks
# ---------------------------------------------------------------------------

def _build_doors(B, lay):
    """Build articulated door pivots (`door_fl`, `door_fr`, `door_rl`, `door_rr`) with outer skin,
    window frame, translucent glass, recessed interior door card + armrest, handles, and tucked side mirrors."""
    W = lay["W"]
    st = lay["st"]
    prof = lay["prof"]
    body = lay["body"]
    gap = lay["gap"]
    y_door0 = lay["y_door0"]
    is_two_tone_luxury = bool(st.get("two_tone_upper") and body == "sedan")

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

        _, _, x2_f, x3_f, x4_f = _side_section_x(lay, z1)
        _, _, x2_r, x3_r, x4_r = _side_section_x(lay, z0)
        x_hinge = max(x2_f, x3_f, x4_f) - 0.015 if kind != "coach" else max(x2_r, x3_r, x4_r) - 0.015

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
            # Outward-tilted dihedral axis clears front fender & A-pillar cleanly!
            dh = B.pivot(
                dname,
                parent="root",
                pos=(sx * (x_hinge + 0.012), _belt_y_at(lay, z1) - 0.02, z1 - 0.025),
                rot=(0.0, 0.0, sx * -0.22),
                extras={"joint": "door", "doorKind": "scissor", "openAxis": "x", "openAngle": 0.88},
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

        # 1. Outer painted door skin matching body cross-section with recessed door-handle finger-pocket cavity
        zh = z1 - 0.14 if kind in ("coach", "slide") else z0 + 0.14
        yh = _belt_y_at(lay, zh) - (0.056 if lay["H"] < 1.38 else 0.066)
        ay_h = max(_arch_y(lay, z) for z in (zh - 0.06, zh, zh + 0.06))
        if yh - 0.038 < ay_h:
            zh = _clamp(zh + (0.06 if kind not in ("coach", "slide") else -0.06), z0 + 0.09, z1 - 0.09)
            yh = max(_belt_y_at(lay, zh) - (0.056 if lay["H"] < 1.38 else 0.066), _arch_y(lay, zh) + 0.044)
        is_flush_h = bool(lay["is_ev"] or body in ("coupe", "supercar") or st.get("fastback") or st.get("coupe_suv"))
        p_zw = 0.066
        p_y_lo, p_y_hi = 0.030, 0.018
        p_depth = 0.008 if is_flush_h else 0.013
        y_pkt = yh - 0.009
        pocket_spec = (zh, y_pkt, p_zw, p_y_lo, p_y_hi, p_depth)
        zs_d = _z_samples(
            z1, z0, lay,
            extra_zs=(zh + p_zw + 0.006, zh + p_zw * 0.72, zh + p_zw * 0.36, zh, zh - p_zw * 0.36, zh - p_zw * 0.72, zh - p_zw - 0.006),
        )
        if is_two_tone_luxury:
            # Maybach / Rolls-Royce authentic upper door shoulder belt two-tone band (non-overlapping to prevent Z-fighting)
            y_split_tt = lambda z: max(_arch_y(lay, z) + 0.048, _belt_y_at(lay, z) - 0.110)  # noqa: E731
            dp.add(
                _make_side_panel(lay, sx, zs_d, lambda z: _arch_y(lay, z), lambda z: y_split_tt(z) - 0.001, thick=0.036, pocket=pocket_spec),
                "paint", tint=1,
            )
            dp.add(
                _make_side_panel(lay, sx, zs_d, y_split_tt, lambda z: _belt_y_at(lay, z), thick=0.036, pocket=pocket_spec),
                "paint", tint=2,
            )
        else:
            dp.add(
                _make_side_panel(lay, sx, zs_d, lambda z: _arch_y(lay, z), lambda z: _belt_y_at(lay, z), thick=0.036, pocket=pocket_spec),
                "paint", tint=1,
            )
        if body in ("suv", "mini_suv", "pickup", "crossover"):
            dp.add(
                _make_side_panel(
                    lay, sx, zs_d,
                    lambda z: _arch_y(lay, z),
                    lambda z: min(_belt_y_at(lay, z) - 0.08, _arch_y(lay, z) + 0.090),
                    thick=0.014,
                    out_off=0.0045,
                ),
                "plastic_black",
            )
        if prof["is_g_wagon"]:
            # G-Class heavy black rub strip cleanly below door handle pocket & exposed door hinges
            y_rub = min(yh - 0.052, _belt_y_at(lay, z1) - 0.125)
            dp.add(box(0.018, 0.030, z1 - z0 - 0.04), "plastic_black", M(sx * (_side_section_x(lay, (z1 + z0) * 0.5)[3] + 0.004), y_rub, (z1 + z0) * 0.5), flat=True)
            for hy_off in (0.12, 0.34):
                dp.add(box(0.022, 0.028, 0.045), "plastic_black", M(sx * (x_hinge + 0.016), y_door0 + hy_off, z1 - 0.025), flat=True)
        if prof["is_corrugated"]:
            _add_corrugated_ribs(dp, lay, z0 + 0.04, z1 - 0.04, max(_arch_y(lay, z1), y_door0) + 0.04, _belt_y_at(lay, z1) - 0.02, sx)
        if prof["split_tailgate_cladding"]:
            # Porsche Macan lower door black sideblade
            dp.add(box(0.016, 0.11, z1 - z0 - 0.06), "plastic_black", M(sx * (_side_section_x(lay, (z1 + z0) * 0.5)[2] + 0.004), y_door0 + 0.12, (z1 + z0) * 0.5), flat=True)

        # 2. Contoured interior door card + upper bolster rail + padded armrest + pull handle + latch + speaker
        z_mid = (z1 + z0) * 0.5
        z_c_hi = z1 - (0.025 if kind == "coach" else 0.042)
        z_c_lo = z0 + (0.042 if kind == "coach" else 0.025)
        if z_c_hi - z_c_lo > 0.14:
            zs_card = [_lerp(z_c_hi, z_c_lo, k / 3.0) for k in range(4)]
            c_lo_row, c_hi_row, r_lo_row, r_hi_row = [], [], [], []
            for zz in zs_card:
                yb_z = _belt_y_at(lay, zz)
                y_hi_z = yb_z - 0.012
                y_lo_z = min(y_hi_z - 0.11, max(lay["floor_y"] + 0.032, _arch_y(lay, zz) + 0.020))
                x_skin_z = min(_side_section_x(lay, zz)[0], _side_section_x(lay, zz)[4])
                x_c_z = x_skin_z - 0.030
                c_lo_row.append((sx * x_c_z, y_lo_z, zz))
                c_hi_row.append((sx * x_c_z, y_hi_z, zz))
                r_lo_row.append((sx * (x_c_z - 0.010), y_hi_z - 0.032, zz))
                r_hi_row.append((sx * (x_c_z - 0.008), y_hi_z - 0.004, zz))
            is_lux_int = bool(
                is_two_tone_luxury
                or st.get("two_tone_upper")
                or st.get("grille") in ("rr_pantheon", "bentley_mesh", "maybach_vert", "maserati_trident")
            )
            panel_mat = "leather_black" if is_lux_int else "plastic_black"
            pad_mat = (
                "leather_cream" if st.get("grille") in ("rr_pantheon", "maybach_vert")
                else ("leather_tan" if (is_lux_int or body in ("coupe", "roadster", "supercar")) else "leather_black")
            )
            accent_mat = "wood_trim" if st.get("grille") in ("rr_pantheon", "bentley_mesh", "maybach_vert") else "alu"
            dp.add(solid_loft([c_lo_row, c_hi_row], thick=0.014), panel_mat)
            dp.add(solid_loft([r_lo_row, r_hi_row], thick=0.018), pad_mat)

            sw_seat_d = _clamp(lay["sx_d"] * 0.84, 0.31, 0.36) if lay["seats"] == 3 else _clamp(W * 0.24, 0.35, 0.46)
            x_seat_edge = lay["sx_d"] + sw_seat_d * 0.5
            arm_len = _clamp((z_c_hi - z_c_lo) * 0.56, 0.16, 0.42)
            z_arm = _lerp(z_c_hi, z_c_lo, 0.48 if kind in ("coach", "slide") else 0.52)
            z_arm_f = min(z_c_hi - 0.02, z_arm + arm_len * 0.5)
            z_arm_r = max(z_c_lo + 0.02, z_arm - arm_len * 0.5)
            yb_arm = min(_belt_y_at(lay, z_arm_f), _belt_y_at(lay, z_arm), _belt_y_at(lay, z_arm_r))
            y_lo_arm = max(_arch_y(lay, z_arm_f), _arch_y(lay, z_arm_r)) + 0.025
            y_arm = max(y_lo_arm + 0.065, yb_arm - (0.142 if lay["H"] >= 1.38 else 0.112))
            y_arm = min(y_arm, yb_arm - 0.072)
            x_card_face = min(
                _side_section_x(lay, z_arm_f)[0], _side_section_x(lay, z_arm_f)[4],
                _side_section_x(lay, z_arm)[0], _side_section_x(lay, z_arm)[4],
                _side_section_x(lay, z_arm_r)[0], _side_section_x(lay, z_arm_r)[4],
            ) - 0.037
            gap_seat = x_card_face - x_seat_edge
            arm_proj = _clamp(gap_seat - 0.024, 0.024, 0.052) if gap_seat >= 0.044 else max(0.020, gap_seat * 0.62)
            if y_arm > y_lo_arm + 0.040 and arm_len > 0.14:
                x_arm_ctr = x_card_face - arm_proj * 0.5 + 0.004
                x_arm_in = x_card_face - arm_proj
                dp.add(box(0.010, 0.016, (z_c_hi - z_c_lo) * 0.88), accent_mat, M(sx * (x_card_face - 0.003), yb_arm - 0.055, (z_c_hi + z_c_lo) * 0.5), flat=True)
                dp.add(hs_bevel(box(arm_proj + 0.012, 0.042, arm_len), 0.009, 2), pad_mat, M(sx * x_arm_ctr, y_arm, z_arm))
                dp.add(box(max(0.018, arm_proj * 0.72), 0.009, _clamp(arm_len * 0.28, 0.055, 0.095)), "plastic_black", M(sx * (x_arm_in + arm_proj * 0.45), y_arm + 0.022, z_arm + arm_len * 0.16), flat=True)
                dp.add(box(0.012, 0.008, 0.022), "alu", M(sx * (x_arm_in + arm_proj * 0.45), y_arm + 0.026, z_arm + arm_len * 0.16), flat=True)
                if kind == "scissor":
                    dp.add(sweep([
                        (sx * (x_arm_in + 0.008), y_arm + 0.016, z_arm + arm_len * 0.08),
                        (sx * (x_arm_in - 0.008), y_arm + 0.046, z_arm + arm_len * 0.20),
                        (sx * (x_card_face - 0.004), y_arm + 0.082, z_arm + arm_len * 0.30),
                    ], 0.009, 5), "leather_tan")
                else:
                    dir_p = -1.0 if kind in ("coach", "slide") else 1.0
                    z_p0 = z_arm + dir_p * arm_len * 0.08
                    z_p1 = _clamp(z_p0 + dir_p * _clamp(arm_len * 0.30, 0.055, 0.105), z_c_lo + 0.035, z_c_hi - 0.035)
                    y_pull_top = min(yb_arm - 0.052, y_arm + 0.095)
                    dp.add(sweep([
                        (sx * (x_card_face - 0.004), y_arm + 0.012, z_p0 - dir_p * 0.015),
                        (sx * (x_arm_in - 0.006), y_arm + 0.042, _lerp(z_p0, z_p1, 0.45)),
                        (sx * (x_arm_in - 0.004), y_pull_top - 0.010, z_p1),
                        (sx * (x_card_face - 0.002), y_pull_top, z_p1 + dir_p * 0.014),
                    ], 0.011, 6), pad_mat)
                    dp.add(sweep([
                        (sx * (x_arm_in - 0.008), y_arm + 0.044, _lerp(z_p0, z_p1, 0.46)),
                        (sx * (x_arm_in - 0.006), y_pull_top - 0.012, z_p1 - dir_p * 0.002),
                    ], 0.007, 5), accent_mat)
                z_lat = (z_c_hi - 0.095) if kind in ("coach", "slide") else (z_c_lo + (0.115 if is_front else 0.095))
                y_lat = min(yb_arm - 0.048, max(y_arm + 0.058, yb_arm - 0.068))
                x_lat = min(_side_section_x(lay, z_lat)[0], _side_section_x(lay, z_lat)[4]) - 0.037
                dp.add(box(0.012, 0.034, 0.082), "plastic_black", M(sx * (x_lat - 0.002), y_lat, z_lat), flat=True)
                dp.add(hs_bevel(box(0.010, 0.015, 0.064), 0.003, 1), "chrome", M(sx * (x_lat - 0.008), y_lat, z_lat))
                if y_arm - y_lo_arm > 0.135:
                    z_spk = z_arm + (arm_len * 0.28 if kind not in ("coach", "slide") else -arm_len * 0.28)
                    y_spk = y_lo_arm + 0.048
                    x_spk = min(_side_section_x(lay, z_spk)[0], _side_section_x(lay, z_spk)[4]) - 0.037
                    dp.add(cyl(0.050, 0.050, 0.010, 12), "steel_dark", M(sx * (x_spk - 0.003), y_spk, z_spk, 0, 0, pi / 2))
                    dp.add(cyl(0.040, 0.040, 0.012, 12), "grille_gloss", M(sx * (x_spk - 0.004), y_spk, z_spk, 0, 0, pi / 2))

        # 3. Sculpted exterior door handle bridged cleanly over recessed finger-pocket cavity (clamped strictly inside W!)
        x_surf = _surface_x_at(lay, zh, yh)
        x_max_out = lay["W"] * 0.5 - 0.001
        h_thick = 0.007 if is_flush_h else 0.011
        x_h_ctr = min(x_surf + (0.000 if is_flush_h else 0.006), x_max_out - h_thick * 0.5)
        if prof["is_vf3"] or lay["is_jeep_open"] or lay["is_cabover"] or prof["is_g_wagon"]:
            h_mat, h_tint = "plastic_black", 0
        elif (
            st.get("chrome_bumper")
            or st.get("grille") in ("rr_pantheon", "vintage_chrome", "merc_classic", "dynamic_shield", "hex_bar", "trapezoid")
            or is_two_tone_luxury
            or lay["id"] in ("car_hyundai_i10", "car_toyota_vios", "car_mitsu_xpander", "car_toyota_fortuner", "car_merc_s_class", "car_merc_e_class")
        ):
            h_mat, h_tint = "chrome", 0
        else:
            h_mat, h_tint = "paint", 1
        # Dark recessed inner pocket guard liner inside the sculpted cavity + front/rear handle pedestals + bridged grip bar
        x_pocket_floor = x_surf - p_depth
        dp.add(box(0.005, 0.032, 0.092), "grille_gloss", M(sx * (x_pocket_floor + 0.0015), y_pkt - 0.002, zh), flat=True)
        if is_flush_h:
            dp.add(hs_bevel(box(0.005, 0.025, 0.138), 0.0015, 1), "grille_gloss", M(sx * (x_surf - 0.004), yh, zh))
            dp.add(hs_bevel(box(h_thick, 0.017, 0.126), 0.003, 2), h_mat, M(sx * (x_h_ctr - 0.001), yh + 0.001, zh), tint=h_tint)
        else:
            for z_ped, l_ped in ((zh + 0.052, 0.022), (zh - 0.052, 0.028)):
                x_p_surf = _surface_x_at(lay, z_ped, yh)
                dp.add(hs_bevel(box(0.016, 0.020, l_ped), 0.003, 1), h_mat, M(sx * min(x_p_surf + 0.001, x_h_ctr - 0.002), yh, z_ped), tint=h_tint)
            dp.add(hs_bevel(box(h_thick, 0.019, 0.132), 0.004, 2), h_mat, M(sx * x_h_ctr, yh, zh), tint=h_tint)

        # 3b. Lower window beltline weatherstrip molding along door top sill (chrome or satin-black + rubber wipe lip)
        trim_mat = _belt_trim_mat(lay)
        hw_b = W * 0.5
        zs_belt = [_lerp(z1 - 0.012, z0 + 0.012, k / 3.0) for k in range(4)]
        b_in, b_out, b_seal = [], [], []
        for zz in zs_belt:
            xb_s = _side_section_x(lay, zz)[4]
            yb_s = _belt_y_at(lay, zz)
            x_o = min(hw_b - 0.002, xb_s + 0.002)
            x_i = xb_s - 0.008
            b_in.append((sx * x_i, yb_s + 0.006, zz))
            b_out.append((sx * x_o, yb_s + 0.006, zz))
            b_seal.append((sx * (xb_s - 0.014), yb_s + 0.009, zz))
        dp.add(solid_loft([b_in, b_out], thick=0.014), trim_mat)
        dp.add(sweep(b_seal, 0.0055, 5), "rubber")

        # 4. Window sash frame + translucent side window glass (frameless clean glass on coupes/supercars!)
        if not lay["is_open_top"] and not (lay["is_jeep_open"] and not st.get("canvas_top")):
            rb = lay["roof_band"]
            zr_top = z0 + (0.036 if (is_front and lay["has_rear_doors"]) else 0.02)
            if is_front:
                zf_top = min(z1 - 0.14, max(zr_top + 0.28, min(lay["z_ws_top"] - 0.01, z1 - 0.18)))
                z_win_f = min(zf_top + 0.02, z1 - 0.16) if not (lay["is_jeep_open"] and st.get("canvas_top")) else (z1 - 0.025)
            else:
                zf_top = z1 - (0.036 if lay["has_rear_doors"] else 0.02)
                z_win_f = z1 - 0.025
            if zf_top - zr_top < 0.14:
                zf_top = z1 - 0.02
                zr_top = z0 + 0.02
            yb_f = _belt_y_at(lay, z_win_f)
            yb_r = _belt_y_at(lay, z0 + 0.025)
            xb_f = _side_section_x(lay, z_win_f)[4] - 0.018
            xb_r = _side_section_x(lay, z0 + 0.025)[4] - 0.018
            xt_f = _roof_x_at(lay, zf_top) - 0.016
            xt_r = _roof_x_at(lay, zr_top) - 0.016
            yt_f = _roof_y_at(lay, zf_top) - rb - 0.016
            yt_r = _roof_y_at(lay, zr_top) - rb - 0.016

            if lay["is_jeep_open"] and st.get("canvas_top"):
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
                is_frameless = body in ("coupe", "supercar") or st.get("fastback")
                sash_mat = "chrome" if is_two_tone_luxury or st.get("grille") in ("merc_classic", "audi_single", "rr_pantheon", "kodo") else "plastic_black"
                if is_front and not is_frameless:
                    z_tri_f = z1 - 0.018
                    yb_tf = _belt_y_at(lay, z_tri_f)
                    xb_tf = _side_section_x(lay, z_tri_f)[4] - 0.018
                    t_tri = 0.24
                    z_apex = _lerp(z_tri_f, zf_top, t_tri)
                    y_apex = _lerp(yb_tf, yt_f, t_tri)
                    x_apex = _lerp(xb_tf, xt_f, t_tri)
                    z_sail = z_apex
                    yb_sail = _belt_y_at(lay, z_sail)
                    xb_sail = _side_section_x(lay, z_sail)[4] - 0.018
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
                    dp.add(sweep([
                        (sx * xb_tf, yb_tf, z_tri_f),
                        (sx * x_apex, y_apex, z_apex),
                        (sx * xt_f, yt_f + 0.004, zf_top),
                        (sx * xt_r, yt_r + 0.004, zr_top),
                        (sx * xb_r, yb_r, z0 + 0.020),
                    ], 0.018, 6), sash_mat)
                    dp.add(sweep([(sx * xb_sail, yb_sail, z_sail), (sx * x_apex, y_apex, z_apex)], 0.011, 6), "plastic_black")
                else:
                    # Frameless coupe/supercar door glass (no black sail gusset triangle!) or clean rear door glass
                    z_f_edge = min(z1 - 0.03, z_win_f + 0.08) if (is_front and is_frameless) else z_win_f
                    yb_f_eff = _belt_y_at(lay, z_f_edge)
                    xb_f_eff = _side_section_x(lay, z_f_edge)[4] - 0.018
                    win_grid = [
                        [(sx * xb_f_eff, yb_f_eff - 0.005, z_f_edge), (sx * xb_r, yb_r - 0.005, z0 + 0.025)],
                        [(sx * xt_f, yt_f, zf_top), (sx * xt_r, yt_r, zr_top)],
                    ]
                    dg.add(solid_loft(win_grid, thick=0.008), "glass")
                    if not is_frameless:
                        dp.add(sweep([(sx * xb_f_eff, yb_f_eff, z_f_edge), (sx * xt_f, yt_f + 0.004, zf_top), (sx * xt_r, yt_r + 0.004, zr_top), (sx * xb_r, yb_r, z0 + 0.020)], 0.018, 6), sash_mat)

        # 5. Front doors carry sculpted aerodynamic side-view mirrors + integrated wrap-around amber LED turn-signal lightbars
        if is_front:
            zm = z1 - 0.14
            ym = _belt_y_at(lay, zm) + 0.028
            xm = _side_section_x(lay, zm)[4]
            has_mirror_led = bool(
                not prof["is_vintage"]
                and not lay["is_jeep_open"]
                and not lay["is_cabover"]
                and not prof["is_vf3"]
                and not lay["is_round_bug"]
            )
            if st.get("lamps") == "vf3_block" or body == "mini_suv":
                cap_mat, cap_tint = "plastic_black", 0
            elif lay["is_mini"] and st.get("roof_two_tone"):
                cap_mat, cap_tint = "sign_white", 0
            else:
                cap_mat, cap_tint = "paint", 1

            if has_mirror_led:
                x_cap_ctr = min(xm + 0.046, lay["W"] * 0.5 + 0.006)
                mir_yaw = sx * 0.14
                mir_m = M(sx * x_cap_ctr, ym + 0.014, zm - 0.006, 0.0, mir_yaw, 0.0)
                # Swept pedestal stalk + lower matte-black housing chin + upper painted skullcap separated by recessed bezel channel
                dp.add(sweep([(sx * (xm - 0.002), ym - 0.016, zm + 0.008), (sx * (x_cap_ctr - 0.024), ym - 0.002, zm - 0.004)], 0.013, 6), "plastic_black")
                dp.add(hs_bevel(box(0.102, 0.020, 0.076), 0.007, 2), "plastic_black", mir_m @ M(0, -0.012, 0))
                dp.add(hs_bevel(box(0.104, 0.032, 0.078), 0.010, 2), cap_mat, mir_m @ M(0, 0.018, -0.002), tint=cap_tint)
                # Recessed dark bezel pocket + integrated wrap-around amber LED turn-signal lightbar (front + outer wing)
                dp.add(hs_bevel(box(0.098, 0.018, 0.074), 0.004, 1), "grille_gloss", mir_m @ M(sx * 0.003, 0.002, 0.003))
                led_x_in = sx * -0.036
                led_x_mid = sx * 0.018
                led_x_out = sx * 0.0545
                led_pts = [
                    (led_x_in, 0.002, 0.0395),
                    (led_x_mid, 0.002, 0.0410),
                    (sx * 0.047, 0.002, 0.0345),
                    (led_x_out, 0.002, 0.018),
                    (led_x_out, 0.002, -0.010),
                ]
                dp.add(solid_loft([
                    [(px, py - 0.0055, pz) for px, py, pz in led_pts],
                    [(px, py + 0.0055, pz) for px, py, pz in led_pts],
                ], thick=0.007), "lens_amber", mir_m)
                dp.add(box(0.010, 0.009, 0.006), "alu", mir_m @ M(led_x_in, 0.002, 0.039), flat=True)
                # Rear mirror glass bezel + reflective mirror face
                dp.add(box(0.084, 0.048, 0.010), "plastic_black", mir_m @ M(0, 0.004, -0.038), flat=True)
                dp.add(box(0.074, 0.040, 0.008), "mirror_glass", mir_m @ M(0, 0.004, -0.042), flat=True)
            else:
                x_cap_ctr = min(xm + 0.044, lay["W"] * 0.5 + 0.012)
                dp.add(box(0.046, 0.022, 0.036), "plastic_black", M(sx * (xm + 0.010), ym - 0.008, zm), flat=True)
                dp.add(hs_bevel(box(0.092, 0.022, 0.070), 0.008, 2), "plastic_black", M(sx * x_cap_ctr, ym - 0.002, zm - 0.008))
                dp.add(hs_bevel(box(0.096, 0.052, 0.074), 0.012, 2), cap_mat, M(sx * x_cap_ctr, ym + 0.022, zm - 0.008), tint=cap_tint)
                dp.add(box(0.078, 0.048, 0.010), "plastic_black", M(sx * x_cap_ctr, ym + 0.019, zm - 0.041), flat=True)
                dp.add(box(0.068, 0.040, 0.008), "mirror_glass", M(sx * x_cap_ctr, ym + 0.019, zm - 0.045), flat=True)


def _build_trunk(B, b_body, lay, ap):
    """Build articulated rear trunk / hatch / tailgate / side-swing / barn doors + anchor-matched taillights."""
    L, W = lay["L"], lay["W"]
    st = lay["st"]
    prof = lay["prof"]
    body = lay["body"]
    tk = lay["trunk"]
    z_rear = lay["z_rear"]
    x_hw = ap["x_ap_belt"] - 0.004
    x_hw_roof = ap["x_ap_roof"] - 0.004
    y_tail_pos = _belt_y_at(lay, z_rear) - 0.065

    tp_main = None
    tr_l = None
    tr_r = None

    pr_y_r = lay["h0"] + (0.17 if prof["is_911"] else 0.21)
    if tk == "decklid":
        z_hinge = lay["z_trunk_hinge"]
        use_c2_deck = bool((prof["is_911"] or lay["is_mid_engine"] or lay["is_fastback"]) and not lay["is_open_top"])
        c2_dk = _fastback_c2_fn(lay) if use_c2_deck else None
        y_hinge = (c2_dk(z_hinge)[0] - 0.008) if (lay["is_mid_engine"] and c2_dk is not None) else ((_roof_y_at(lay, z_hinge) - 0.010) if lay["is_mid_engine"] else (c2_dk(z_hinge)[0] if c2_dk is not None else _belt_y_at(lay, z_hinge)))
        z_lip = _tail_z_at_x(lay, 0.0) + 0.012
        y_lip = c2_dk(z_lip)[0] if c2_dk else _belt_y_at(lay, z_rear)
        ang_deck = 0.72 if lay["is_open_top"] else (0.64 if lay["is_mid_engine"] else 0.74)
        th = B.add_trunk("trunk", hinge_pos=(0.0, y_hinge, z_hinge), open_axis="x", open_angle=ang_deck, kind="decklid")
        tp = th.part()
        tp_main = tp
        tg = th.glass() if lay["is_mid_engine"] else None

        deck_mat = "paint"
        deck_tint = 2 if (st.get("two_tone_upper") and body == "sedan") else (0 if (st.get("two_tone_upper") and body == "hatch") else 1)
        if deck_tint == 0:
            deck_mat = "#181b20"

        if lay["is_mid_engine"] and not lay["is_open_top"]:
            # Mid-engine 7-station C2 contoured clamshell flush with flying buttresses + angled louvers!
            c2_me = _fastback_c2_fn(lay)
            xh_top = x_hw_roof
            z_lip_c = z_lip + 0.012
            d_grid = []
            for k in range(7):
                tk_k = k / 6.0
                sm = _smoothstep(tk_k)
                xk = _lerp(xh_top, x_hw, sm)
                zk_c = _lerp(z_hinge, z_lip_c, tk_k)
                zk_e = _lerp(z_hinge, _tail_z_at_x(lay, xk) + 0.014, tk_k)
                yk_c = c2_me(zk_c)[0]
                yk_e = c2_me(zk_e)[0]
                d_grid.append([(-xk, yk_e - 0.004, zk_e), (0.0, yk_c + 0.008, zk_c), (xk, yk_e - 0.004, zk_e)])
            y_end_c = c2_me(z_lip_c)[0]
            y_end_e = c2_me(_tail_z_at_x(lay, x_hw) + 0.014)[0]
            d_grid.append([(-x_hw * 0.96, y_end_e - 0.026, _tail_z_at_x(lay, x_hw) + 0.010), (0.0, y_end_c - 0.026, z_lip_c - 0.004), (x_hw * 0.96, y_end_e - 0.026, _tail_z_at_x(lay, x_hw) + 0.010)])
            tp.add(solid_loft(d_grid, thick=0.022), "paint", tint=1)
            # Engine bay viewing window + sculpted tangent-aligned V8/V10 cooling louvers along C2 contour
            hw_grid_me = []
            for k in range(7):
                tk_k = k / 6.0
                zk = _lerp(z_hinge - 0.04, z_lip_c + 0.14, tk_k)
                xk = _lerp(xh_top, x_hw, _smoothstep(tk_k)) * 0.80
                yk = c2_me(zk)[0] + 0.008
                hw_grid_me.append([(-xk, yk, zk), (xk, yk, zk)])
            tg.add(solid_loft(hw_grid_me, thick=0.008), "glass")
            for k in range(6):
                t_l = (k + 0.6) / 6.6
                zz_l = _lerp(z_hinge - 0.06, z_lip_c + 0.12, t_l)
                yy_l, slope_l = c2_me(zz_l)
                rx_l = -atan2(slope_l, 1.0) - 0.09
                w_l = _lerp(xh_top, x_hw, _smoothstep(t_l)) * 1.32
                tp.add(box(w_l, 0.008, 0.024), "#101216", M(0, yy_l + 0.006, zz_l, rx_l), flat=True)
                tp.add(hs_bevel(box(w_l * 0.96, 0.009, 0.018), 0.002, 1), "chrome_dark", M(0, yy_l + 0.012, zz_l, rx_l - 0.06))
            if st.get("spoiler") and lay["id"] == "car_lamborghini_huracan":
                # Sculpted Huracan Performance contoured rear wing on swept swan-neck pylons (never brick slab)
                xs_w = [-x_hw * 0.94, -x_hw * 0.48, 0.0, x_hw * 0.48, x_hw * 0.94]
                y_w_lo = y_end_c + 0.068
                tp.add(solid_loft([
                    [(px, y_w_lo + 0.012 * (px / x_hw) ** 2, _tail_z_at_x(lay, px) + 0.095) for px in xs_w],
                    [(px, y_w_lo + 0.024 + 0.012 * (px / x_hw) ** 2, _tail_z_at_x(lay, px) + 0.015) for px in xs_w],
                ], thick=0.016), "chrome_dark")
                for sx in (1, -1):
                    tp.add(hs_bevel(box(0.014, 0.064, 0.13), 0.003, 2), "chrome_dark", M(sx * x_hw * 0.94, y_w_lo + 0.016, _tail_z_at_x(lay, sx * x_hw * 0.94) + 0.055))
                    tp.add(box(0.018, 0.068, 0.055), "plastic_black", M(sx * x_hw * 0.50, y_end_c + 0.036, z_lip_c + 0.052, 0.24), flat=True)
            _build_trunk_grab_and_camera(tp, 0.0, y_end_c - 0.018, z_lip_c - 0.006)
        else:
            lip_drop = 0.032 if prof["is_911"] else 0.082
            if c2_dk is not None:
                d_grid = []
                for k in range(7):
                    tk_k = k / 6.0
                    zk_c = _lerp(z_hinge, z_lip, tk_k)
                    zk_e = _lerp(z_hinge, _tail_z_at_x(lay, x_hw) + 0.012, tk_k)
                    yc_k = c2_dk(zk_c)[0]
                    ye_k = c2_dk(zk_e)[0]
                    d_grid.append([(-x_hw, ye_k - 0.002, zk_e), (0.0, yc_k + 0.008, zk_c), (x_hw, ye_k - 0.002, zk_e)])
                yc_end = c2_dk(z_lip)[0]
                ye_end = c2_dk(_tail_z_at_x(lay, x_hw) + 0.012)[0]
                d_grid.append([(-x_hw * 0.96, ye_end - lip_drop, _tail_z_at_x(lay, x_hw) + 0.006), (0.0, yc_end - lip_drop, z_lip - 0.004), (x_hw * 0.96, ye_end - lip_drop, _tail_z_at_x(lay, x_hw) + 0.006)])
                tp.add(solid_loft(d_grid, thick=0.024), deck_mat, tint=deck_tint)
            else:
                d_grid = [
                    [(-x_hw, y_hinge - 0.004, z_hinge), (0.0, y_hinge + 0.012, z_hinge), (x_hw, y_hinge - 0.004, z_hinge)],
                    [(-x_hw, y_lip, _tail_z_at_x(lay, x_hw) + 0.012), (0.0, y_lip + 0.012, z_lip), (x_hw, y_lip, _tail_z_at_x(lay, x_hw) + 0.012)],
                    [(-x_hw * 0.96, y_lip - lip_drop, _tail_z_at_x(lay, x_hw) + 0.006), (0.0, y_lip - lip_drop, z_lip - 0.004), (x_hw * 0.96, y_lip - lip_drop, _tail_z_at_x(lay, x_hw) + 0.006)],
                ]
                tp.add(solid_loft(d_grid, thick=0.026), deck_mat, tint=deck_tint)
            if prof["is_911"]:
                # Porsche 911 sculpted dark intake valley + tangent-aligned longitudinal cooling louvers + continuous C2 ducktail
                for k_l in range(6):
                    zz_l = _lerp(z_hinge - 0.04, z_lip + 0.09, (k_l + 0.5) / 6.0)
                    yy_l, slope_l = c2_dk(zz_l)
                    rx_l = -atan2(slope_l, 1.0) - 0.06
                    tp.add(box(x_hw * 1.18, 0.006, 0.022), "#101216", M(0, yy_l + 0.016, zz_l, rx_l), flat=True)
                    tp.add(hs_bevel(box(x_hw * 1.12, 0.007, 0.014), 0.002, 1), "chrome_dark", M(0, yy_l + 0.021, zz_l, rx_l - 0.04))
                _build_trunk_grab_and_camera(tp, 0.0, yc_end - 0.024, z_lip - 0.006)
            else:
                tp.add(box(x_hw * 1.35, 0.018, 0.018), "chrome", M(0, y_lip - 0.020, z_lip - 0.016), flat=True)
                if not (st.get("grille") == "vf_v" and prof["lightbar_rear"]):
                    _add_brand_emblem(tp, lay["brand"], 0.0, y_lip - 0.020, z_lip - 0.023, rear=True, scale=0.80)
                _build_trunk_grab_and_camera(tp, 0.0, y_lip - 0.045, z_lip - 0.020)
                if st.get("spoiler") and not (lay["is_fastback"] and not lay["is_open_top"]):
                    if prof["is_ioniq6"] or (body == "sedan" and lay["id"] not in ("car_bmw_m3", "car_subaru_wrx", "car_mitsu_lancer")):
                        xs_sp = [-x_hw * 0.90, -x_hw * 0.45, 0.0, x_hw * 0.45, x_hw * 0.90]
                        tp.add(solid_loft([
                            [(px, y_lip + 0.004, _tail_z_at_x(lay, px) + 0.065) for px in xs_sp],
                            [(px, y_lip + 0.036, _tail_z_at_x(lay, px) + 0.002) for px in xs_sp],
                        ], thick=0.018), "paint", tint=1)
                    else:
                        tp.add(hs_bevel(box(x_hw * 1.84, 0.024, 0.14), 0.006, 2), "paint", M(0, y_lip + 0.092, z_lip + 0.05), tint=1)
                        for sx in (1, -1):
                            tp.add(box(0.024, 0.082, 0.06), "plastic_black", M(sx * x_hw * 0.55, y_lip + 0.048, z_lip + 0.05), flat=True)

    elif tk == "hatch":
        z_hinge = lay["z_roof_rear"]
        y_hinge = _roof_y_at(lay, z_hinge)
        y_belt_r = ap["y_belt_r"]
        y_bot = ap["y_sill_rear"] - 0.008
        z_hb = ap["z_hatch_belt"]
        z_bot = _tail_z_at_x(lay, 0.0) + 0.008

        th = B.add_trunk("trunk", hinge_pos=(0.0, y_hinge, z_hinge), open_axis="x", open_angle=0.96, kind="hatch")
        tp = th.part()
        tp_main = tp
        tg = th.glass()

        if lay["is_mid_engine"]:
            # Mid-engine hatch (Porsche Cayman): 7-station C2 sloped fastback glass + 7x4 curved rear hatch tracking _tail_z_at_x!
            c2_cm = _fastback_c2_fn(lay)
            xs_cm = [-x_hw + k * (2.0 * x_hw / 6.0) for k in range(7)]
            h_grid = []
            for row_t in (0.0, 0.34, 0.68, 1.0):
                row_pts = []
                for px in xs_cm:
                    u = abs(px) / max(0.05, x_hw)
                    yt_x = _lerp(c2_cm(z_bot)[0] + 0.006, y_belt_r, u ** 1.35)
                    zt_x = _tail_z_at_x(lay, px) + _lerp(0.003, 0.008, u)
                    zb_x = _tail_z_at_x(lay, px) + _lerp(0.001, 0.008, u)
                    row_pts.append((px, _lerp(yt_x, y_bot, row_t), _lerp(zt_x, zb_x, row_t)))
                h_grid.append(row_pts)
            tp.add(solid_loft(h_grid, thick=0.024), "paint", tint=1)
            for sx in (1, -1):
                pil_cm = []
                for k in range(7):
                    tk_k = k / 6.0
                    zk_p = _lerp(z_hinge, z_bot + 0.02, tk_k)
                    pil_cm.append((sx * _lerp(x_hw_roof - 0.01, x_hw - 0.01, _smoothstep(tk_k)), c2_cm(zk_p)[0] - 0.004, zk_p))
                tp.add(sweep(pil_cm, 0.024, 6), "paint", tint=1)
            hw_grid = []
            for k in range(7):
                tk_k = k / 6.0
                zk_g = _lerp(z_bot + 0.02, z_hinge, tk_k)
                xk_g = _lerp(x_hw - 0.03, x_hw_roof - 0.03, _smoothstep(tk_k))
                yk_g = c2_cm(zk_g)[0] - 0.002
                hw_grid.append([(-xk_g, yk_g, zk_g), (0.0, yk_g + 0.012, zk_g - 0.008), (xk_g, yk_g, zk_g)])
            tg.add(solid_loft(hw_grid, thick=0.008), "glass")
            _build_trunk_grab_and_camera(tp, 0.0, y_belt_r - 0.032, z_bot - 0.004)
        else:
            # Standard Hatch / SUV / MPV / Coupe-SUV / Liftback: 7x4 curved FLUSH lower hatch + curved inner card (zero AO bleed!)
            is_c2_lift = bool(lay["is_liftback"] and not st.get("coupe_suv"))
            c2_lb_t = _fastback_c2_fn(lay) if is_c2_lift else None
            z_hb_ctr = z_bot if not lay["is_liftback"] else z_hb
            xs_h = [-x_hw + k * (2.0 * x_hw / 6.0) for k in range(7)]
            h_grid = []
            for row_t in (0.0, 0.34, 0.68, 1.0):
                row_pts = []
                for px in xs_h:
                    zt_p = _tail_z_at_x(lay, px) + 0.014
                    if c2_lb_t is not None:
                        yt_p = _lerp(c2_lb_t(zt_p)[0], y_belt_r, (abs(px) / x_hw) ** 1.6 * 0.45)
                    else:
                        yt_p = y_belt_r + (0.010 if abs(px) < 0.01 else 0.005 * (1.0 - (abs(px) / x_hw) ** 2))
                    row_pts.append((px, _lerp(yt_p, y_bot, row_t), zt_p))
                h_grid.append(row_pts)
            hatch_mat = "#181b20" if (st.get("two_tone_upper") and body == "hatch") else "paint"
            hatch_tint = 0 if hatch_mat != "paint" else 1
            tp.add(solid_loft(h_grid, thick=0.026), hatch_mat, tint=hatch_tint)

            # Curved inner trim liner strictly offset +0.036m inside `_tail_z_at_x` so it NEVER pokes through outer hatch paint!
            xs_in = [-x_hw * 0.86, -x_hw * 0.43, 0.0, x_hw * 0.43, x_hw * 0.86]
            in_grid = [
                [(px, y_belt_r - 0.030, _tail_z_at_x(lay, px) + 0.036) for px in xs_in],
                [(px, y_bot + 0.024, _tail_z_at_x(lay, px) + 0.036) for px in xs_in],
            ]
            tp.add(solid_loft(in_grid, thick=0.012), "plastic_black")
            if not st.get("panel_van") and not is_c2_lift:
                xs_tr = [-x_hw * 0.60, 0.0, x_hw * 0.60]
                tp.add(solid_loft([
                    [(px, y_belt_r - 0.040, _tail_z_at_x(lay, px) - 0.003) for px in xs_tr],
                    [(px, y_belt_r - 0.020, _tail_z_at_x(lay, px) - 0.003) for px in xs_tr],
                ], thick=0.012), "chrome")
                if not (st.get("grille") == "vf_v" and prof["lightbar_rear"]) and (y_belt_r - y_bot >= 0.18):
                    z_em_h = _tail_z_at_x(lay, 0.0) - (0.011 if prof["lightbar_rear"] else 0.002)
                    _add_brand_emblem(tp, lay["brand"], 0.0, y_belt_r - 0.068, z_em_h, rear=True, scale=0.90)

            z_hb_edge = _tail_z_at_x(lay, x_hw) + 0.014
            if lay["is_liftback"]:
                crown_h = 0.032 if is_c2_lift else 0.040
                def _lift_arc(tk, zq=None):
                    if c2_lb_t is not None and zq is not None:
                        return c2_lb_t(zq)[0]
                    return _lerp(y_belt_r + 0.006, y_hinge, tk) + 0.016 * sin(tk * pi)

                z_hdr_lo = _lerp(z_bot, z_hinge, 0.86)
                y_hdr_lo = _lift_arc(0.86, z_hdr_lo)
                xh_lo = _lerp(x_hw, x_hw_roof, 0.86)
                tp.add(solid_loft([
                    [(-xh_lo, y_hdr_lo, z_hdr_lo), (0.0, y_hdr_lo + crown_h * 0.88, z_hdr_lo - 0.008), (xh_lo, y_hdr_lo, z_hdr_lo)],
                    [(-x_hw_roof, y_hinge, z_hinge), (0.0, y_hinge + crown_h, z_hinge - 0.010), (x_hw_roof, y_hinge, z_hinge)],
                ], thick=0.028), hatch_mat, tint=hatch_tint)

                if prof["double_lip_spoiler"]:
                    for sx in (1, -1):
                        tp.add(hs_bevel(box(x_hw_roof * 0.72, 0.020, 0.085), 0.005, 2), "plastic_black", M(sx * x_hw_roof * 0.50, y_hinge + 0.018, z_hinge - 0.04, 0.22))
                elif (st.get("spoiler") or lay["is_coupe_suv"]) and not is_c2_lift:
                    xs_sp = [-x_hw * 0.90, -x_hw * 0.45, 0.0, x_hw * 0.45, x_hw * 0.90]
                    tp.add(solid_loft([
                        [(px, y_belt_r + 0.008, _tail_z_at_x(lay, px) + 0.052) for px in xs_sp],
                        [(px, y_belt_r + 0.032, _tail_z_at_x(lay, px) - 0.012) for px in xs_sp],
                    ], thick=0.016), hatch_mat, tint=hatch_tint)

                n_st = 7 if is_c2_lift else 4
                for sx in (1, -1):
                    pil_pts = []
                    for k in range(n_st):
                        tk = k / (n_st - 1)
                        zk = _lerp(z_hb_edge, z_hinge, tk)
                        xk = _lerp(x_hw - 0.010, x_hw_roof - 0.010, _smoothstep(tk) if is_c2_lift else tk)
                        pil_pts.append((sx * xk, _lift_arc(tk, zk), zk))
                    tp.add(sweep(pil_pts, 0.022, 6), "plastic_black")

                hw_grid = []
                for k in range(n_st):
                    tk = k / (n_st - 1)
                    zk = _lerp(z_hb_edge, z_hinge, tk)
                    xk = _lerp(x_hw - 0.022, x_hw_roof - 0.022, _smoothstep(tk) if is_c2_lift else tk)
                    yk = _lift_arc(tk, zk)
                    hw_grid.append([(-xk, yk, zk), (0.0, yk + crown_h * (0.35 + 0.55 * tk), zk - 0.008), (xk, yk, zk)])
                tg.add(solid_loft(hw_grid, thick=0.008), "glass")
            else:
                tp.add(hs_bevel(box(x_hw_roof * 1.94, 0.030, 0.095), 0.007, 2), hatch_mat, M(0, y_hinge + 0.012, z_hinge - 0.038, -0.06), tint=hatch_tint)
                if prof["double_lip_spoiler"]:
                    for sx in (1, -1):
                        tp.add(hs_bevel(box(x_hw_roof * 0.72, 0.024, 0.10), 0.006, 2), "plastic_black", M(sx * x_hw_roof * 0.50, y_hinge + 0.034, z_hinge - 0.05))
                elif st.get("spoiler"):
                    tp.add(hs_bevel(box(x_hw * 1.82, 0.026, 0.10), 0.006, 2), hatch_mat, M(0, y_belt_r + 0.022, z_hb_ctr - 0.01), tint=hatch_tint)

                # Side hatch window pillars aligned flush with D-pillar inner edge (`x_ap_belt`..`x_ap_roof`)
                for sx in (1, -1):
                    tp.add(sweep([(sx * (x_hw_roof - 0.010), y_hinge - 0.008, z_hinge), (sx * (x_hw - 0.010), y_belt_r, z_hb_edge)], 0.024, 6), "plastic_black")
                hw_grid = [
                    [(-x_hw + 0.02, y_belt_r + 0.005, z_hb_edge), (0.0, y_belt_r + 0.012, _tail_z_at_x(lay, 0.0) + 0.004), (x_hw - 0.02, y_belt_r + 0.005, z_hb_edge)],
                    [(-x_hw_roof + 0.02, y_hinge - 0.01, z_hinge), (0.0, y_hinge + 0.004, z_hinge - 0.01), (x_hw_roof - 0.02, y_hinge - 0.01, z_hinge)],
                ]
                tg.add(solid_loft(hw_grid, thick=0.008), "glass")
            # Rear-hatch wiper assembly (attached cleanly to moving hatch `tp` on SUVs/hatches/MPVs/wagons/glass vans)
            has_rear_wiper = bool(
                body in ("suv", "mini_suv", "hatch", "mpv", "wagon", "crossover", "van")
                and not lay["is_mid_engine"]
                and not st.get("panel_van")
                and lay["id"] not in ("car_porsche_cayman", "car_merc_amg_gt", "car_audi_a7")
            )
            if has_rear_wiper:
                def _rgl_pt(x, u_r):
                    if lay["is_liftback"]:
                        xk_g = _lerp(x_hw - 0.022, x_hw_roof - 0.022, _smoothstep(u_r) if is_c2_lift else u_r)
                        ax_g = _clamp(abs(x) / max(0.18, xk_g), 0.0, 1.0)
                        zk_g = _lerp(z_hb_edge, z_hinge, u_r)
                        yk_g = _lift_arc(u_r, zk_g)
                        cr_k = crown_h * (0.35 + 0.55 * u_r) * (1.0 - ax_g * ax_g)
                        return Vector((x, yk_g + cr_k, zk_g - 0.008 * (1.0 - ax_g * ax_g)))
                    xu = _lerp(x_hw - 0.02, x_hw_roof - 0.02, u_r)
                    ax_g = _clamp(abs(x) / max(0.18, xu), 0.0, 1.0)
                    arch_g = 1.0 - ax_g * ax_g
                    y0_g = y_belt_r + 0.005 + 0.007 * arch_g
                    z0_g = _lerp(z_hb_edge, _tail_z_at_x(lay, 0.0) + 0.004, arch_g)
                    y1_g = y_hinge - 0.01 + 0.014 * arch_g
                    z1_g = z_hinge - 0.010 * arch_g
                    return Vector((x, _lerp(y0_g, y1_g, u_r), _lerp(z0_g, z1_g, u_r)))

                def _rgl_nrm(x):
                    d = _rgl_pt(x, 1.0) - _rgl_pt(x, 0.0)
                    return Vector((0.0, d.z, -d.y)).normalized()

                # Subtle lower rear-glass blackout border behind glass + pivot hub clearly above hatch lip + tapered arm + curved blade
                x_fr_hw = max(0.22, x_hw - 0.03)
                tp.add(solid_loft([
                    [tuple(_rgl_pt(x_fr_hw * fx, 0.0) - _rgl_nrm(x_fr_hw * fx) * 0.0055) for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)],
                    [tuple(_rgl_pt(x_fr_hw * fx, 0.145) - _rgl_nrm(x_fr_hw * fx) * 0.0055) for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)],
                ], thick=0.004), "#0b0d10")
                u_piv_r = 0.068
                p_rpiv = _rgl_pt(0.0, u_piv_r) + _rgl_nrm(0.0) * 0.0065
                n0_r = _rgl_nrm(0.0)
                rot_rpiv = atan2(n0_r.z, n0_r.y)
                tp.add(cyl(0.014, 0.015, 0.015, 10), "plastic_black", M(*p_rpiv, rot_rpiv, 0.0, 0.0))
                tp.add(cyl(0.006, 0.006, 0.017, 8), "steel_dark", M(*p_rpiv, rot_rpiv, 0.0, 0.0))
                rw_len = _clamp(x_hw * 0.56, 0.25, 0.37)
                x_rw0, x_rw1 = 0.035, rw_len
                x_rmid = _lerp(x_rw0, x_rw1, 0.45)
                p_rsad = _rgl_pt(x_rmid, 0.132) + _rgl_nrm(x_rmid) * 0.0125
                tp.add(sweep([tuple(p_rpiv + n0_r * 0.006), tuple(p_rsad)], 0.0056, 6), "plastic_black")
                rb_pts, rs_pts = [], []
                for k in range(5):
                    tk = k / 4.0
                    bx = _lerp(x_rw0, x_rw1, tk)
                    bu = _lerp(0.105, 0.155, tk) + 0.006 * sin(tk * pi)
                    bn = _rgl_nrm(bx)
                    bp = _rgl_pt(bx, bu)
                    rb_pts.append(tuple(bp + bn * 0.0082))
                    if 0.15 <= tk <= 0.85:
                        rs_pts.append(tuple(bp + bn * 0.0116))
                tp.add(sweep(rb_pts, 0.0058, 6), "rubber")
                if len(rs_pts) >= 2:
                    tp.add(sweep(rs_pts, 0.0042, 5), "steel_dark")
            if y_belt_r - 0.124 >= y_bot + 0.032:
                _build_trunk_grab_and_camera(tp, 0.0, y_belt_r - 0.122, _tail_z_at_x(lay, 0.0) + 0.001)
            else:
                _build_trunk_grab_and_camera(tp, 0.0, y_bot + 0.032, _tail_z_at_x(lay, 0.0) + 0.006)

    elif tk == "tailgate":
        y_floor = lay["y_bed_floor"]
        y_top = lay["y_bed_top"]
        z_hinge = _tail_z_at_x(lay, 0.0) + 0.010
        gate_h = max(0.28, y_top - y_floor)
        th = B.add_trunk("trunk", hinge_pos=(0.0, y_floor, z_hinge), open_axis="x", open_angle=-1.48, kind="tailgate")
        tp = th.part()
        tp_main = tp
        tp.add(hs_bevel(box(x_hw * 1.98, gate_h, 0.054), 0.008, 2), "paint", M(0, y_floor + gate_h * 0.5, z_hinge), tint=1)
        tp.add(box(x_hw * 1.88, gate_h * 0.88, 0.012), "plastic_black", M(0, y_floor + gate_h * 0.5, z_hinge + 0.032), flat=True)
        _build_trunk_grab_and_camera(tp, 0.0, y_top - 0.08, z_hinge - 0.022)
        if st.get("spare_tail"):
            sw_y = y_floor + gate_h * 0.55
            sw_z = z_hinge - 0.075
            tp.add(cyl(lay["rw"] * 0.88, lay["rw"] * 0.88, 0.14, 16), "tyre", M(0, sw_y, sw_z, pi / 2, 0, 0))
            tp.add(cyl(lay["rw"] * 0.54, lay["rw"] * 0.54, 0.15, 14), "steel_dark", M(0, sw_y, sw_z, pi / 2, 0, 0))

    elif tk == "side_swing":
        y_bot = ap["y_sill_rear"] - 0.006
        y_top = _roof_y_at(lay, lay["z_roof_rear"])
        y_belt = ap["y_belt_r"]
        z_hinge = _tail_z_at_x(lay, 0.0) + 0.008
        th = B.add_trunk("trunk", hinge_pos=(-x_hw, (y_bot + y_top) * 0.5, z_hinge), open_axis="y", open_angle=1.35, kind="side_swing")
        tp = th.part()
        tp_main = tp
        tg = th.glass()
        tp.add(hs_bevel(box(x_hw * 1.98, y_belt - y_bot, 0.054), 0.008, 2), "paint", M(0, (y_bot + y_belt) * 0.5, z_hinge), tint=1)
        tp.add(box(x_hw * 1.82, y_belt - y_bot - 0.06, 0.012), "plastic_black", M(0, (y_bot + y_belt) * 0.5, z_hinge + 0.032), flat=True)
        for sx in (1, -1):
            tp.add(box(0.055, y_top - y_belt, 0.044), "paint", M(sx * (x_hw - 0.028), (y_belt + y_top) * 0.5, z_hinge), tint=1, flat=True)
        tp.add(box(x_hw * 1.96, 0.050, 0.044), "paint", M(0, y_top - 0.025, z_hinge), tint=1, flat=True)
        tg.add(box(x_hw * 1.72, max(0.18, y_top - y_belt - 0.06), 0.008), "glass", M(0, (y_belt + y_top) * 0.5, z_hinge), flat=True)
        tp.add(box(0.032, 0.11, 0.024), "chrome", M(x_hw - 0.10, y_belt - 0.08, z_hinge - 0.034), flat=True)
        cam_x = max(0.22, x_hw - 0.16) if st.get("spare_tail") else 0.0
        _build_trunk_grab_and_camera(tp, cam_x, max(y_bot + 0.04, y_belt - 0.122), z_hinge - 0.020)
        if st.get("spare_tail"):
            sp_r = lay["rw"] * 0.90
            sp_x = 0.0 if prof["is_g_wagon"] else 0.10
            sp_y = y_belt - 0.02
            sp_z = z_hinge - 0.078
            tp.add(cyl(sp_r, sp_r, 0.15, 16), "tyre", M(sp_x, sp_y, sp_z, pi / 2, 0, 0))
            tp.add(cyl(sp_r * 0.72, sp_r * 0.72, 0.165, 16), "paint" if prof["is_g_wagon"] else "plastic_black", M(sp_x, sp_y, sp_z, pi / 2, 0, 0), tint=1 if prof["is_g_wagon"] else 0)

    elif tk == "barn":
        # Full-width cabin rear barn doors matching `ap["x_ap_belt"]` with zero side slits!
        y_bot = ap["y_sill_rear"] - 0.006
        y_top = _roof_y_at(lay, lay["z_roof_rear"])
        y_belt = ap["y_belt_r"]
        z_hinge = _tail_z_at_x(lay, 0.0) + 0.008
        half_w = x_hw - 0.004
        for sfx, sx, ang in (("trunk_l", 1, -1.75), ("trunk_r", -1, 1.75)):
            th = B.add_trunk(sfx, hinge_pos=(sx * x_hw, (y_bot + y_top) * 0.5, z_hinge), open_axis="y", open_angle=ang, kind="barn")
            tp = th.part()
            if sx > 0:
                tr_l = tp
            else:
                tr_r = tp
            cx = sx * (half_w * 0.5 + 0.004)
            tp.add(hs_bevel(box(half_w, y_belt - y_bot, 0.048), 0.007, 2), "paint", M(cx, (y_bot + y_belt) * 0.5, z_hinge), tint=1)
            tp.add(box(half_w * 0.88, y_belt - y_bot - 0.06, 0.012), "plastic_black", M(cx, (y_bot + y_belt) * 0.5, z_hinge + 0.028), flat=True)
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
            if sx > 0:
                _build_trunk_grab_and_camera(tp, min(cx + 0.04, 0.16), max(y_bot + 0.04, y_belt - 0.122), z_hinge - 0.020)

    _build_taillights(b_body, tp_main, tr_l, tr_r, lay, ap, y_tail_pos)


# ---------------------------------------------------------------------------
# Full Hollow Interior, Dashboard, Steering & Calibrated Seats
# ---------------------------------------------------------------------------

def _add_hvac_vent(it, pos, w, h, trim_mat="alu", is_round=False, rot_x=0.0, rot_y=0.0):
    """Add recessed HVAC air-vent housing with outer trim bezel, dark plenum recess, directional louvre slats & slider tab."""
    m = M(*pos, rot_x, rot_y, 0.0)
    if is_round:
        r_v = min(w, h) * 0.50
        # Hollow outer bezel ring proud of recessed black plenum & cross-vane louvres
        n_r = 14
        r_o, r_i = r_v, r_v * 0.78
        V_r, F_r = [], []
        for k in range(n_r):
            a = 2.0 * pi * k / n_r
            ca, sa = cos(a), sin(a)
            for rad, zz in ((r_o, 0.004), (r_o, -0.009), (r_i, -0.010), (r_i, 0.004)):
                V_r.append((rad * ca, rad * sa, zz))
        for k in range(n_r):
            k2 = (k + 1) % n_r
            for j in range(4):
                j2 = (j + 1) % 4
                F_r.append((k * 4 + j, k2 * 4 + j, k2 * 4 + j2, k * 4 + j2))
        it.add((V_r, F_r), trim_mat, m)
        it.add(cyl(r_v * 0.82, r_v * 0.82, 0.008, 14), "#0b0d11", m @ M(0, 0, 0.001, pi / 2, 0, 0))
        for dy in (-r_v * 0.34, 0.0, r_v * 0.34):
            it.add(box(r_v * 1.44, 0.0042, 0.007), "steel_dark", m @ M(0, dy, -0.0055), flat=True)
        it.add(box(0.0042, r_v * 1.38, 0.006), "steel_dark", m @ M(0, 0, -0.0060), flat=True)
        it.add(cyl(0.0060, 0.0060, 0.007, 8), "chrome", m @ M(0, 0, -0.0072, pi / 2, 0, 0))
    else:
        bt = 0.0055
        # True 4-bar hollow metallic bezel frame surrounding deep dark recessed louver bay
        it.add(box(w, bt, 0.013), trim_mat, m @ M(0, (h - bt) * 0.5, -0.003), flat=True)
        it.add(box(w, bt, 0.013), trim_mat, m @ M(0, -(h - bt) * 0.5, -0.003), flat=True)
        it.add(box(bt, h - bt * 2.0, 0.013), trim_mat, m @ M((w - bt) * 0.5, 0, -0.003), flat=True)
        it.add(box(bt, h - bt * 2.0, 0.013), trim_mat, m @ M(-(w - bt) * 0.5, 0, -0.003), flat=True)
        it.add(box(w - bt * 1.6, h - bt * 1.6, 0.008), "#0b0d11", m @ M(0, 0, 0.001), flat=True)
        for dy in (-h * 0.22, 0.0, h * 0.22):
            it.add(box(w - bt * 1.8, 0.0038, 0.007), "steel_dark", m @ M(0, dy, -0.0050), flat=True)
        it.add(box(0.011, 0.0068, 0.007), "chrome", m @ M(0, 0, -0.0068), flat=True)


def _add_contoured_headrest(it, x, y, z, hr_w, hr_h, recline, seat_mat, accent_mat="alu", sport_pass=False):
    """Build smooth rounded-shell headrest with wraparound lateral wing bolsters & guide stems (zero driver skull clash)."""
    m_hr = M(x, y, z, recline + 0.06, 0.0, 0.0)
    z_f_ctr = 0.020
    z_b_ctr = -0.046
    # 5-station closed 12-point organic perimeter loft (zero boxy corners from 3/4 rear/side views)
    hr_secs = []
    for yf, w_sc, h_sc, z_w_off in (
        (-0.50, 0.86, 0.84, 0.008),
        (-0.26, 1.00, 0.96, 0.022),
        (0.05, 0.98, 1.00, 0.024),
        (0.32, 0.88, 0.94, 0.016),
        (0.50, 0.68, 0.78, 0.006),
    ):
        yy = yf * hr_h
        hw_r = hr_w * 0.5 * w_sc
        z_r_mid = _lerp(z_f_ctr, z_b_ctr, 0.45) * h_sc
        hr_secs.append([
            (-hw_r * 0.98, yy, z_r_mid + 0.014),
            (-hw_r * 0.92, yy, z_f_ctr + z_w_off),
            (-hw_r * 0.62, yy, z_f_ctr + z_w_off * 0.55),
            (-hw_r * 0.25, yy, z_f_ctr + 0.002),
            (0.0, yy, z_f_ctr),
            (hw_r * 0.25, yy, z_f_ctr + 0.002),
            (hw_r * 0.62, yy, z_f_ctr + z_w_off * 0.55),
            (hw_r * 0.92, yy, z_f_ctr + z_w_off),
            (hw_r * 0.98, yy, z_r_mid + 0.014),
            (hw_r * 0.82, yy, z_b_ctr * h_sc + 0.010),
            (0.0, yy, z_b_ctr * h_sc),
            (-hw_r * 0.82, yy, z_b_ctr * h_sc + 0.010),
        ])
    it.add(loft(hr_secs, caps=True), seat_mat, m_hr)
    # Dual chrome headrest support guide posts + subtle sport pass-through trim bezel
    for dx_p in (-0.042, 0.042):
        it.add(cyl(0.0055, 0.0055, 0.052, 8), "chrome", m_hr @ M(dx_p, -hr_h * 0.56, -0.012))
    if sport_pass:
        it.add(hs_bevel(box(hr_w * 0.36, 0.022, 0.014), 0.004, 1), accent_mat, m_hr @ M(0, -hr_h * 0.34, z_f_ctr - 0.005))
        it.add(box(hr_w * 0.24, 0.011, 0.016), "#101216", m_hr @ M(0, -hr_h * 0.34, z_f_ctr - 0.004), flat=True)


def _build_interior(B, it, lay, ap):
    """Build cabin carpet floor, dashboard with HVAC vent louvres, sculpted gauge binnacle & infotainment bezel,
    console gear selector & drive-mode dial, steering column stalks, bolstered seats & headrests, and seat anchors."""
    W = lay["W"]
    st = lay["st"]
    prof = lay["prof"]
    body = lay["body"]
    sx_d = lay["sx_d"]
    seat_y = lay["seat_y"]
    floor_y = lay["floor_y"]
    seat_z = lay["seat_z"]
    rear_z = lay["rear_z"]
    zc = lay["z_cowl"]

    # 1. Interior carpeted floor pan
    z_fw = min(zc + 0.10, seat_z + 0.66)
    z_fl_end = (rear_z - 0.25) if rear_z is not None else (seat_z - 0.30)
    cab_w = _clamp(W * 0.78, 0.92, 1.56)
    it.add(box(cab_w, 0.030, max(0.50, z_fw - z_fl_end)), "carpet", M(0, floor_y - 0.015, (z_fw + z_fl_end) * 0.5), flat=True)

    # 2. Sculpted Dashboard, HVAC Vent Louvres, Gauge Binnacle & Infotainment Display Bezel
    is_narrow_cab = bool(W < 1.74 or lay["is_mini"] or prof["is_vf3"] or "minio" in lay["id"])
    st_z = min(zc - 0.14, seat_z + CAR["wheel_c"][2])
    dash_depth = 0.20 if is_narrow_cab else 0.25
    dash_z = min(zc - (0.055 if is_narrow_cab else 0.09), st_z + (0.245 if is_narrow_cab else 0.22))
    dash_y = seat_y + CAR["wheel_c"][1] - (0.045 if is_narrow_cab else 0.05)
    dash_w = cab_w * 0.96
    dash_mat = "leather_tan" if st.get("two_tone_upper") else "plastic_black"
    dash_trim_mat = "wood_trim" if st.get("grille") in ("rr_pantheon", "bentley_mesh", "maybach_vert") else ("chrome" if prof["is_vintage"] else "alu")
    it.add(hs_bevel(box(dash_w, 0.19 if is_narrow_cab else 0.20, dash_depth), 0.018, 2), dash_mat, M(0, dash_y + 0.01, dash_z))
    z_dash_face = dash_z - dash_depth * 0.5 - 0.003
    it.add(box(dash_w * 0.92, 0.016, 0.014), dash_trim_mat, M(0, dash_y + 0.02, z_dash_face), flat=True)

    # Recessed HVAC vent louvres (round turbine vents on Porsche/Mercedes/MINI/Fiat/TT, framed louvres elsewhere)
    use_round_vents = bool(
        prof["is_911"] or lay["is_mini"] or prof["is_round_bug"]
        or lay["brand"] == "Mercedes-Benz" or lay["id"] == "car_audi_tt"
    )
    vw_outer = 0.068 if is_narrow_cab else 0.082
    vw_ctr = 0.066 if is_narrow_cab else 0.078
    vh_vent = 0.054 if use_round_vents else 0.036
    vent_specs = [
        (dash_w * 0.39, dash_y + 0.058, vw_outer),
        (-dash_w * 0.39, dash_y + 0.058, vw_outer),
        (-0.078, dash_y + 0.056, vw_ctr),
        (0.024, dash_y + 0.056, vw_ctr),
    ]
    for vx, vy, vw in vent_specs:
        _add_hvac_vent(it, (vx, vy, z_dash_face), vw, vh_vent, trim_mat=("chrome" if use_round_vents else "alu"), is_round=use_round_vents)

    # Sculpted arched driver gauge binnacle hood + recessed instrument dials / cockpit display
    binn_w = _clamp(W * 0.145, 0.21, 0.29) if is_narrow_cab else 0.29
    binn_z = dash_z - (0.030 if is_narrow_cab else 0.048)
    binn_d = 0.115 if is_narrow_cab else 0.125
    binn_y = dash_y + 0.098
    it.add(hs_bevel(box(binn_w, 0.098, binn_d), 0.014, 2), "plastic_black", M(sx_d, binn_y, binn_z))
    # Curved overhanging anti-glare visor brow projecting cleanly over recessed gauge dials
    brow_xs = [sx_d + binn_w * fx for fx in (-0.48, -0.26, 0.0, 0.26, 0.48)]
    brow_ys = (binn_y + 0.016, binn_y + 0.046, binn_y + 0.056, binn_y + 0.046, binn_y + 0.016)
    z_binn_f = binn_z - binn_d * 0.5
    it.add(solid_loft([
        [(px, py, binn_z + 0.015) for px, py in zip(brow_xs, brow_ys)],
        [(px, py + 0.004, z_binn_f - 0.022) for px, py in zip(brow_xs, brow_ys)],
    ], thick=0.012), "plastic_black")
    it.add(box(binn_w * 0.84, 0.068, 0.010), "#0c121b", M(sx_d, binn_y + 0.002, z_binn_f - 0.002), flat=True)
    if not lay["is_ev"] or prof["is_911"] or prof["is_vintage"]:
        # Recessed twin/triple gauge bezels with dark faces & indicator needles
        dial_offs = (-0.064, 0.0, 0.064) if prof["is_911"] else (-0.054, 0.054)
        for idx_d, dx_g in enumerate(dial_offs):
            r_g = 0.029 if (prof["is_911"] and idx_d == 1) else 0.025
            it.add(cyl(r_g, r_g, 0.010, 14), "chrome" if prof["is_vintage"] else "alu", M(sx_d + dx_g, binn_y + 0.003, z_binn_f - 0.005, pi / 2, 0, 0))
            it.add(cyl(r_g * 0.80, r_g * 0.80, 0.011, 14), "#0b1a2d", M(sx_d + dx_g, binn_y + 0.003, z_binn_f - 0.006, pi / 2, 0, 0))
            it.add(box(0.003, r_g * 0.62, 0.004), "sign_red", M(sx_d + dx_g + 0.004, binn_y + 0.006, z_binn_f - 0.012, 0, 0, -0.55), flat=True)
    else:
        it.add(hs_bevel(box(binn_w * 0.80, 0.062, 0.008), 0.002, 1), "alu", M(sx_d, binn_y + 0.002, z_binn_f - 0.004))
        it.add(box(binn_w * 0.74, 0.052, 0.009), "#10243d", M(sx_d, binn_y + 0.002, z_binn_f - 0.006), flat=True)
        it.add(box(binn_w * 0.52, 0.008, 0.005), "#38bdf8", M(sx_d, binn_y - 0.014, z_binn_f - 0.010), flat=True)

    # Angled center infotainment display bezel (recessed + shifted clear of narrow/micro-EV wheel rims while driver-readable)
    if prof["is_vintage"]:
        for dx_g in (-0.055, 0.055):
            it.add(cyl(0.036, 0.036, 0.018, 12), "chrome", M(dx_g, dash_y + 0.08, z_dash_face + 0.006, pi / 2, 0, 0))
            it.add(cyl(0.028, 0.028, 0.020, 12), "#14181e", M(dx_g, dash_y + 0.08, z_dash_face + 0.004, pi / 2, 0, 0))
        it.add(hs_bevel(box(0.155, 0.046, 0.016), 0.004, 1), "chrome", M(0, dash_y + 0.038, z_dash_face))
        it.add(box(0.132, 0.030, 0.012), "#14181e", M(0, dash_y + 0.038, z_dash_face - 0.004), flat=True)
    else:
        x_wheel_in = sx_d - 0.165
        if is_narrow_cab:
            scr_w = _clamp((x_wheel_in - 0.020) * 1.38, 0.138, 0.186)
            scr_h = 0.102
            scr_x = max(-0.056, min(-0.016, x_wheel_in - 0.088 - scr_w * 0.5))
            if x_wheel_in - (scr_x + scr_w * 0.5) < 0.082:
                scr_w = max(0.132, (x_wheel_in - scr_x - 0.082) * 2.0)
            scr_y = dash_y + 0.122
            scr_z = dash_z - 0.072
            scr_yaw = -0.08
        else:
            scr_w = 0.26 if (lay["is_ev"] or body in ("suv", "sedan", "crossover") and W >= 1.80) else 0.205
            scr_h = 0.128
            scr_x = max(-0.045, min(0.0, x_wheel_in - 0.080 - scr_w * 0.5))
            scr_y = dash_y + 0.138
            scr_z = dash_z - 0.094
            scr_yaw = -0.10
        scr_m = M(scr_x, scr_y, scr_z, 0.15, scr_yaw, 0.0)
        it.add(box(0.078, 0.052, 0.056), "plastic_black", M(scr_x, scr_y - 0.028, scr_z + 0.028), flat=True)
        # Multi-layer piano-black outer bezel + metallic chamfered frame + recessed glass display + lower control bar & rotary dial
        it.add(hs_bevel(box(scr_w + 0.014, scr_h + 0.014, 0.014), 0.005, 2), "#111318", scr_m @ M(0, 0, 0.002))
        it.add(hs_bevel(box(scr_w, scr_h, 0.014), 0.004, 2), "alu", scr_m @ M(0, 0, -0.002))
        it.add(box(scr_w - 0.016, scr_h - 0.018, 0.010), "#0f2036", scr_m @ M(0, 0.004, -0.008), flat=True)
        it.add(box(scr_w - 0.032, 0.010, 0.006), "#38bdf8", scr_m @ M(0, -scr_h * 0.28, -0.011), flat=True)
        it.add(box(scr_w * 0.72, 0.016, 0.010), "plastic_black", scr_m @ M(0, -scr_h * 0.44, -0.006), flat=True)
        it.add(cyl(0.008, 0.008, 0.012, 10), "chrome", scr_m @ M(0, -scr_h * 0.44, -0.010, pi / 2, 0, 0))

    # 3. Sculpted Center Console + Gear Selector + Drive-Mode Dial + Armrest + Rear AC Vent Louvres
    seat_mat = "leather_cream" if st.get("grille") in ("rr_pantheon", "maybach_vert") else (
        "leather_tan" if body in ("coupe", "roadster", "supercar") or st.get("two_tone_upper") else "leather_black"
    )
    if lay["seats"] == 3:
        sw_seat = _clamp(sx_d * 0.84, 0.31, 0.36)
        sw_mid = max(0.28, min(0.36, (sx_d - sw_seat * 0.5) * 1.80))
    else:
        sw_seat = _clamp(W * 0.24, 0.35, 0.46)
        sw_mid = sw_seat
        cons_w = _clamp(sx_d * 2.0 - sw_seat - 0.05, 0.13, 0.21)
        cons_f = min(dash_z - 0.06, seat_z + 0.44)
        cons_r = seat_z - 0.24
        cons_len = max(0.48, cons_f - cons_r)
        cons_z = (cons_f + cons_r) * 0.5
        cons_mat = "wood_trim" if st.get("grille") in ("rr_pantheon", "bentley_mesh", "maybach_vert") else "leather_black"
        y_deck = seat_y + 0.038
        # Lower center tunnel + slim forward waterfall stack neatly tucked under dash ahead of gear selector
        it.add(hs_bevel(box(cons_w, max(0.11, y_deck - floor_y), cons_len), 0.012, 2), cons_mat, M(0, (floor_y + y_deck) * 0.5, cons_z))
        it.add(hs_bevel(box(cons_w * 0.78, max(0.08, dash_y - y_deck + 0.03), 0.072), 0.010, 2), "plastic_black", M(0, (y_deck + dash_y) * 0.5, cons_f + 0.015, 0.36, 0, 0))
        for sx in (1, -1):
            it.add(box(0.014, 0.022, cons_len * 0.78), "alu", M(sx * (cons_w * 0.5 + 0.002), y_deck - 0.014, cons_z - 0.02), flat=True)
        # Dual recessed cupholders behind controls
        z_sh = min(cons_f - 0.145, seat_z + 0.195)
        z_cup = z_sh - 0.125
        for dx_c in (-0.032, 0.032):
            it.add(cyl(0.026, 0.026, 0.012, 10), "alu", M(dx_c, y_deck + 0.004, z_cup))
            it.add(cyl(0.021, 0.021, 0.014, 10), "#0e1014", M(dx_c, y_deck + 0.005, z_cup))
        # Framed center console control deck (gear selector + knurled drive-mode rotary dial + start/stop & EPB switches)
        deck_w = min(cons_w * 0.88, 0.125)
        it.add(hs_bevel(box(deck_w, 0.014, 0.145), 0.004, 2), "alu", M(0, y_deck + 0.004, z_sh - 0.024))
        it.add(box(deck_w - 0.014, 0.016, 0.132), "#111318", M(0, y_deck + 0.005, z_sh - 0.024), flat=True)
        z_sel = z_sh + 0.012
        z_dial = z_sh - 0.056
        if lay["is_ev"]:
            # EV knurled metallic rotary PRND gear dial
            it.add(cyl(0.025, 0.028, 0.024, 14), "chrome", M(0, y_deck + 0.020, z_sel))
            it.add(cyl(0.019, 0.019, 0.026, 14), "plastic_black", M(0, y_deck + 0.022, z_sel))
            it.add(cyl(0.012, 0.012, 0.028, 12), "alu", M(0, y_deck + 0.023, z_sel))
        else:
            # Sculpted shift gate bezel + pleated leather shift boot + chrome stalk + T-grip leather/alloy knob
            it.add(hs_bevel(box(0.054, 0.010, 0.062), 0.003, 1), "alu", M(0, y_deck + 0.010, z_sel))
            it.add(cyl(0.015, 0.027, 0.042, 10), "leather_black", M(0, y_deck + 0.030, z_sel))
            it.add(cyl(0.009, 0.008, 0.072, 8), "chrome", M(0, y_deck + 0.066, z_sel - 0.005, -0.14, 0, 0))
            it.add(hs_bevel(box(0.046, 0.025, 0.042), 0.007, 2), "leather_black", M(0, y_deck + 0.102, z_sel - 0.011))
            it.add(box(0.028, 0.010, 0.024), "alu", M(0, y_deck + 0.112, z_sel - 0.011), flat=True)
        # Tactile drive-mode selector dial + start/stop push button + EPB toggle behind shifter
        it.add(cyl(0.018, 0.020, 0.016, 12), "alu", M(0.022, y_deck + 0.015, z_dial))
        it.add(cyl(0.014, 0.014, 0.018, 12), "#14181e", M(0.022, y_deck + 0.017, z_dial))
        it.add(cyl(0.011, 0.011, 0.014, 10), "sign_red" if prof["is_sport_trim"] else "chrome", M(-0.024, y_deck + 0.014, z_dial + 0.010))
        it.add(hs_bevel(box(0.018, 0.012, 0.022), 0.002, 1), "alu", M(-0.024, y_deck + 0.014, z_dial - 0.016))
        # Sculpted center armrest storage box + padded leather lid + recessed rear HVAC vent louvres
        arm_z = seat_z - 0.08
        arm_len = 0.25
        arm_w = cons_w * 0.96
        it.add(hs_bevel(box(arm_w, 0.095, arm_len), 0.010, 2), cons_mat, M(0, seat_y + 0.095, arm_z))
        it.add(hs_bevel(box(arm_w * 0.98, 0.034, arm_len * 0.96), 0.009, 2), seat_mat, M(0, seat_y + 0.152, arm_z))
        _add_hvac_vent(it, (0.0, seat_y + 0.092, arm_z - arm_len * 0.5 - 0.002), arm_w * 0.68, 0.052, trim_mat="alu", is_round=False)

    # 4. Pedals & Windshield-Mounted Interior Rear-View Mirror
    for px, pw in ((sx_d - 0.07, 0.036), (sx_d + 0.02, 0.056)):
        it.add(box(pw, 0.08, 0.016), "alu", M(px, floor_y + 0.07, min(zc - 0.06, seat_z + CAR["foot"][1] + 0.04), 0.45, 0, 0), flat=True)
    if not lay["is_jeep_open"] or st.get("canvas_top"):
        y_ws_hdr = _roof_y_at(lay, lay["z_ws_top"])
        z_mir = lay["z_ws_top"] - 0.072
        y_mir = y_ws_hdr - 0.080
        it.add(sweep([(0.0, y_ws_hdr - 0.018, lay["z_ws_top"] - 0.022), (0.0, y_mir + 0.014, z_mir + 0.008)], 0.008, 6), "plastic_black")
        it.add(hs_bevel(box(0.185, 0.048, 0.020), 0.007, 2), "plastic_black", M(0, y_mir, z_mir))
        it.add(box(0.168, 0.036, 0.006), "chrome", M(0, y_mir, z_mir - 0.009), flat=True)

    # 5. Bolstered Contoured Seats, Sculpted Headrest Bolsters & Calibrated Seat Anchors
    recline = CAR["recline"]

    def _add_seat(x, y, z, back_h=0.52, w_cushion=sw_seat, is_rear=False):
        # Main seat cushion + sculpted lateral thigh bolsters
        it.add(hs_bevel(box(w_cushion, 0.094, 0.44), 0.022, 3), seat_mat, M(x, y - 0.048, z + 0.02))
        bw_th = max(0.045, w_cushion * 0.17)
        for sx_b in (1, -1):
            it.add(hs_bevel(box(bw_th, 0.046, 0.38), 0.014, 3), seat_mat, M(x + sx_b * (w_cushion * 0.42), y + 0.004, z + 0.01, 0, 0, -sx_b * 0.18))
        ped_h = max(0.04, y - 0.095 - floor_y)
        it.add(box(w_cushion * 0.72, ped_h, 0.32), "steel_dark", M(x, floor_y + ped_h * 0.5, z), flat=True)
        # Reclined backrest + lateral torso side bolsters
        bz = z - 0.20 + sin(recline) * (back_h * 0.5)
        by = y + cos(recline) * (back_h * 0.5) - 0.02
        it.add(hs_bevel(box(w_cushion * 0.90, back_h, 0.096), 0.022, 3), seat_mat, M(x, by, bz, recline, 0, 0))
        for sx_b in (1, -1):
            it.add(hs_bevel(box(bw_th, back_h * 0.76, 0.070), 0.014, 3), seat_mat, M(x + sx_b * (w_cushion * 0.39), by - 0.01, bz + 0.032, recline, sx_b * 0.24, 0))
        # Twin chrome headrest stems + bezel collars + sculpted contoured headrest bolsters (roofline-clamped for rear seats)
        hz = z - 0.20 + sin(recline) * (back_h + 0.095)
        if lay["is_open_top"] or (lay["is_jeep_open"] and not st.get("canvas_top")):
            roof_lim = lay["y_belt"] + 0.24
        else:
            cantrail_pad = 0.132 if abs(x) > _roof_x_at(lay, hz) * 0.62 else 0.115
            roof_lim = _roof_y_at(lay, hz) - (cantrail_pad if is_rear else 0.125)
        hy = min(roof_lim, y + cos(recline) * (back_h + 0.095))
        hy_top_back = y + cos(recline) * back_h - 0.02
        hz_top_back = z - 0.20 + sin(recline) * back_h
        for sx_r in (1, -1):
            it.add(cyl(0.006, 0.006, 0.095, 6), "chrome", M(x + sx_r * 0.052, hy - 0.062, hz - sin(recline) * 0.045, recline, 0, 0))
            if is_rear:
                it.add(cyl(0.012, 0.012, 0.014, 8), "plastic_black", M(x + sx_r * 0.052, hy_top_back + 0.004, hz_top_back, recline, 0, 0))
        hr_w = 0.205 if is_rear else 0.195
        hr_h = 0.138 if is_rear else 0.148
        _add_contoured_headrest(
            it, x, hy, hz, hr_w, hr_h, recline, seat_mat,
            accent_mat="chrome_dark" if prof["is_sport_trim"] else "alu",
            sport_pass=(not is_rear and (body in ("supercar", "coupe") or prof["is_sport_trim"])),
        )
        return hy, hz

    _add_seat(sx_d, seat_y, seat_z)
    B.anchors["seat"] = (sx_d, seat_y, seat_z)
    if lay["seats"] >= 2:
        _add_seat(-sx_d, seat_y, seat_z)
        B.anchors["seat2"] = (-sx_d, seat_y, seat_z)
    if lay["seats"] == 3:
        _add_seat(0.0, seat_y, seat_z - 0.02, back_h=0.46, w_cushion=sw_mid)
        B.anchors["seat3"] = (0.0, seat_y, seat_z - 0.02)
    elif lay["seats"] >= 4 and rear_z is not None:
        hy_r, hz_r = _add_seat(sx_d, seat_y, rear_z, back_h=0.48, is_rear=True)
        _add_seat(-sx_d, seat_y, rear_z, back_h=0.48, is_rear=True)
        it.add(box(sx_d * 1.4, 0.095, 0.42), seat_mat, M(0, seat_y - 0.048, rear_z + 0.02), flat=True)
        it.add(box(sx_d * 1.3, 0.46, 0.090), seat_mat, M(0, seat_y + 0.20, rear_z - 0.24, recline, 0, 0), flat=True)
        # Rear seatback cargo-side carpet backing + low-profile sculpted rear center headrest
        it.add(box(min(cab_w * 0.88, sx_d * 2.0 + sw_seat * 0.84), 0.44, 0.016), "carpet", M(0, seat_y + 0.19, rear_z - 0.285, recline, 0, 0), flat=True)
        if not lay["is_open_top"] and not prof["is_911"] and sx_d > 0.26:
            hy_mid = min(_roof_y_at(lay, hz_r) - 0.155, hy_r - 0.042)
            for sx_c in (-0.036, 0.036):
                it.add(cyl(0.005, 0.005, 0.068, 6), "chrome", M(sx_c, hy_mid - 0.048, hz_r - sin(recline) * 0.03, recline, 0, 0))
            _add_contoured_headrest(it, 0.0, hy_mid, hz_r, 0.150, 0.096, recline, seat_mat)
        B.anchors["seat3"] = (sx_d, seat_y, rear_z)
        B.anchors["seat4"] = (-sx_d, seat_y, rear_z)

        # 5b. Rear Parcel Shelf (sedan / hatch / liftback / coupe) & Retractable Roller Cargo Cover (SUV / crossover / MPV)
        tk = lay["trunk"]
        no_cover = (
            tk == "none"
            or body in ("pickup", "cabover_truck")
            or lay["is_mid_engine"]
            or lay["is_open_top"]
            or (lay["is_jeep_open"] and not st.get("canvas_top"))
            or st.get("panel_van")
        )
        if not no_cover:
            z_cov_f = rear_z - 0.345
            z_tail_ctr = _tail_z_at_x(lay, 0.0)
            z_cov_r_ctr = max(z_tail_ctr + 0.095, lay["z_trunk_hinge"] + 0.058) if tk == "decklid" else (z_tail_ctr + 0.095)
            if z_cov_f - z_cov_r_ctr >= 0.14:
                z_mid_cov = (z_cov_f + z_cov_r_ctr) * 0.5
                y_belt_cov = min(_belt_y_at(lay, z_cov_f), ap["y_belt_r"]) - 0.028
                y_roof_cov = min(_roof_y_at(lay, z_cov_r_ctr), _roof_y_at(lay, z_mid_cov)) - 0.105
                c2_cov = _fastback_c2_fn(lay) if (lay["is_liftback"] or prof["is_911"] or (lay["is_fastback"] and not lay["is_open_top"])) else None
                if c2_cov is not None:
                    y_roof_cov = min(y_roof_cov, c2_cov(z_cov_r_ctr)[0] - 0.062)
                y_cov = min(y_belt_cov, y_roof_cov)
                if y_cov >= lay["y_bed_floor"] + 0.14:
                    x_cov_f = min(ap["x_ap_belt"] - 0.045, _side_section_x(lay, z_cov_f)[4] - 0.065)
                    x_cov_r = min(ap["x_ap_belt"] - 0.045, _side_section_x(lay, z_cov_r_ctr)[4] - 0.065)
                    if x_cov_f > 0.24 and x_cov_r > 0.22:
                        is_suv_cover = bool((body in ("suv", "mini_suv", "crossover", "mpv") or (body == "van" and lay["seats"] >= 4)) and tk != "decklid")
                        xs_cov_f = [x_cov_f * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
                        xs_cov_r = [x_cov_r * fx for fx in (-1.0, -0.5, 0.0, 0.5, 1.0)]
                        if is_suv_cover:
                            # Retractable SUV roller tonneau cassette bar + stretched ribbed cargo cover + pull handle
                            z_roll = z_cov_f - 0.030
                            it.add(cyl(0.026, 0.026, x_cov_f * 1.92, 12), "plastic_black", M(0, y_cov, z_roll, 0, 0, pi / 2))
                            it.add(cyl(0.028, 0.028, x_cov_f * 0.42, 10), "alu", M(0, y_cov, z_roll, 0, 0, pi / 2))
                            for sx_e in (1, -1):
                                it.add(hs_bevel(box(0.038, 0.056, 0.072), 0.006, 2), "steel_dark", M(sx_e * (x_cov_f - 0.014), y_cov - 0.002, z_roll))
                                it.add(hs_bevel(box(0.034, 0.036, 0.052), 0.005, 2), "steel_dark", M(sx_e * (x_cov_r - 0.012), y_cov - 0.004, _tail_z_at_x(lay, sx_e * x_cov_r) + 0.095))
                            tonneau_grid = [
                                [(px, y_cov, z_roll - 0.014) for px in xs_cov_f],
                                [(px, y_cov, _tail_z_at_x(lay, px) + 0.096) for px in xs_cov_r],
                            ]
                            it.add(solid_loft(tonneau_grid, thick=0.012), "carpet")
                            for rib_x in (-x_cov_r * 0.52, 0.0, x_cov_r * 0.52):
                                z_rib_r = _tail_z_at_x(lay, rib_x) + 0.100
                                it.add(box(0.016, 0.008, max(0.10, z_roll - z_rib_r)), "plastic_black", M(rib_x, y_cov + 0.006, (z_roll + z_rib_r) * 0.5), flat=True)
                            it.add(hs_bevel(box(x_cov_r * 1.92, 0.022, 0.032), 0.004, 2), "plastic_black", M(0, y_cov, z_cov_r_ctr + 0.006))
                            it.add(hs_bevel(box(0.14, 0.018, 0.042), 0.004, 2), "alu", M(0, y_cov - 0.002, z_cov_r_ctr - 0.012))
                            it.add(box(0.095, 0.014, 0.016), "#101216", M(0, y_cov - 0.003, z_cov_r_ctr - 0.020), flat=True)
                        else:
                            # Rigid molded sedan/hatch/coupe/liftback parcel shelf + perimeter lip + rear speaker grilles
                            shelf_mat = "leather_tan" if st.get("two_tone_upper") or st.get("grille") in ("rr_pantheon", "bentley_mesh", "maybach_vert") else "carpet"
                            z_edge_fn = (lambda px: max(_tail_z_at_x(lay, px) + 0.095, lay["z_trunk_hinge"] + 0.058)) if tk == "decklid" else (lambda px: _tail_z_at_x(lay, px) + 0.095)
                            shelf_grid = [
                                [(px, y_cov, z_cov_f) for px in xs_cov_f],
                                [(px, y_cov, z_edge_fn(px)) for px in xs_cov_r],
                            ]
                            it.add(solid_loft(shelf_grid, thick=0.018), shelf_mat)
                            it.add(hs_bevel(box(x_cov_r * 1.88, 0.024, 0.028), 0.004, 2), "plastic_black", M(0, y_cov + 0.004, z_cov_r_ctr + 0.010))
                            if x_cov_r > 0.38:
                                for sx_s in (1, -1):
                                    it.add(hs_bevel(box(min(0.20, x_cov_r * 0.42), 0.010, min(0.14, (z_cov_f - z_cov_r_ctr) * 0.42)), 0.003, 1), "steel_dark", M(sx_s * x_cov_r * 0.56, y_cov + 0.010, z_mid_cov))
                            if tk == "decklid" and not lay["is_open_top"]:
                                it.add(hs_bevel(box(0.16, 0.024, 0.044), 0.004, 2), "plastic_black", M(0, y_cov + 0.016, z_cov_r_ctr + 0.022))
                                it.add(box(0.135, 0.012, 0.010), "lens_red", M(0, y_cov + 0.016, z_cov_r_ctr + 0.002), flat=True)
                            elif tk == "hatch" and not prof["is_vf3"]:
                                for sx_c in (1, -1):
                                    it.add(cyl(0.011, 0.011, 0.022, 8), "plastic_black", M(sx_c * (x_cov_r - 0.05), y_cov + 0.014, z_cov_r_ctr + 0.025))

    # 6. Fixed steering column shroud + left/right indicator/wiper stalks (`it`), plus tilted 3-spoke wheel (`steering`)
    wc = CAR["wheel_c"]
    st_pos = (sx_d + wc[0], seat_y + wc[1], min(zc - 0.14, seat_z + wc[2]))
    st_tilt = -0.35
    B.steering = dict(pos=st_pos, tilt=st_tilt)
    sw_m = M(*st_pos, st_tilt, 0, 0)
    # Fixed column shroud extending forward into dash + angled left turn-signal & right wiper stalks clear of fingers
    it.add(cyl(0.040, 0.046, 0.125, 12), "plastic_black", sw_m @ M(0, -0.006, 0.088, pi / 2, 0, 0))
    for sx_st, tip_l in ((1, 0.132), (-1, 0.128)):
        it.add(sweep([
            (sx_st * 0.034, 0.006, 0.054),
            (sx_st * (tip_l - 0.025), 0.026, 0.054),
        ], [0.0062, 0.0072], 6), "plastic_black", sw_m)
        it.add(cyl(0.0085, 0.0078, 0.016, 8), "chrome_dark", sw_m @ M(sx_st * (tip_l - 0.032), 0.024, 0.054, 0, 0, sx_st * (pi / 2 - 0.25)))
        it.add(hs_bevel(box(0.032, 0.014, 0.016), 0.003, 1), "plastic_black", sw_m @ M(sx_st * (tip_l - 0.010), 0.030, 0.054, 0, 0, sx_st * 0.24))

    sw = B.part("steering")
    sw.add(sweep([(0.148 * cos(t * pi / 6), 0.148 * sin(t * pi / 6), 0.0) for t in range(13)], 0.017, 8), "rubber", sw_m)
    sw.add(cyl(0.038, 0.038, 0.052, 12), "plastic_black", sw_m @ M(0, 0, 0.004, pi / 2, 0, 0))
    # Contoured central airbag horn boss & metallic emblem ring
    sw.add(hs_bevel(box(0.078, 0.072, 0.028), 0.008, 2), "leather_black", sw_m @ M(0, -0.006, -0.014))
    sw.add(cyl(0.018, 0.018, 0.008, 12), "chrome", sw_m @ M(0, -0.004, -0.026, pi / 2, 0, 0))
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.125, 0.024, 0.016), "alu", sw_m @ M(cos(t) * 0.072, sin(t) * 0.072, 0, 0, 0, t), flat=True)
    if prof["is_sport_trim"] or lay["is_ev"]:
        for sx_p in (1, -1):
            sw.add(hs_bevel(box(0.028, 0.068, 0.008), 0.002, 1), "alu", sw_m @ M(sx_p * 0.098, 0.018, 0.022, 0, sx_p * 0.12, 0))


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

def build_car(B: ArticulatedVB, sp: dict):
    """Build an articulated passenger car / SUV / MPV / pickup / van / jeep / supercar into `B`."""
    lay = _car_layout(sp)
    ap = _rear_aperture(lay)
    st = lay["st"]

    b_body, _, it = _build_body_shell(B, lay, ap)
    _build_doors(B, lay)
    _build_trunk(B, b_body, lay, ap)
    _build_interior(B, it, lay, ap)

    w_style = st.get("wheel", "alloy5")
    whitewall = bool(st.get("whitewall"))
    is_sport = w_style == "sport" or lay["body"] in ("supercar", "coupe")
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * lay["wx"], lay["rw"], lay["zf"]), lay["rw"], lay["tw"],
                steer=True, style=w_style, side=sx, show_caliper=is_sport, whitewall=whitewall, seg=16)
        B.wheel("wheel_r" + nm, (sx * lay["wx"], lay["rw"], lay["zr"]), lay["rw"], lay["tw"],
                steer=False, style=w_style, side=sx, show_caliper=is_sport, whitewall=whitewall, seg=16)
