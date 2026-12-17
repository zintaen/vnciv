"""Hard-Surface PBR head prop & hat builders for G5a/humans (tools/blender/chars.py & upgrade_npc_props.py).

Every hat is authored in Three.js reference head space (HEAD_TOP, HEAD_Z_REF) with clean manifold geometry,
24-36 segment smooth profiles, multi-part trim/piping/emblems, and vnkit_lib.MAT roughness/metalness values
(exporting _RM + 20-ray BVH vertex AO into people-base.glb.gz with zero embedded textures).
"""
from __future__ import annotations

from math import atan2, cos, exp, pi, sin, sqrt

import numpy as np

from vnkit_lib import M, box, cyl, lathe, sphere, sweep

# Configured at import/call time by chars.py or upgrade_npc_props.py
_HEAD_TOP = 1.56
_HEAD_Z_REF = 0.036
_HS_BEVEL = None
_TWO_SIDED = None
_W = "#ffffff"


def configure(head_top: float, head_z_ref: float, hs_bevel=None, two_sided=None):
    """Bind exact MakeHuman reference head constants and mesh helpers from chars.py."""
    global _HEAD_TOP, _HEAD_Z_REF, _HS_BEVEL, _TWO_SIDED
    _HEAD_TOP = float(head_top)
    _HEAD_Z_REF = float(head_z_ref)
    _HS_BEVEL = hs_bevel
    _TWO_SIDED = two_sided


def _bevel(part, off: float = 0.002, seg: int = 2):
    return _HS_BEVEL(part, off=off, seg=seg) if _HS_BEVEL is not None else part


def _two_sided_part(V, F, back: float = 0.0025):
    if _TWO_SIDED is not None:
        return _TWO_SIDED(V, F, back=back)
    return V, F


def _star_emblem(outer_r: float = 0.0068, inner_r: float = 0.0029, depth: float = 0.0022):
    """Sharp 5-pointed raised star crest mesh facing +Z."""
    V = [(0.0, 0.0, depth * 0.65), (0.0, 0.0, -depth * 0.35)]
    for k in range(10):
        a = pi * 0.5 + 2.0 * pi * k / 10.0
        r = outer_r if (k % 2 == 0) else inner_r
        V.append((r * cos(a), r * sin(a), 0.0))
    F = []
    for k in range(10):
        k2 = (k + 1) % 10
        F.append((0, 2 + k, 2 + k2))
        F.append((1, 2 + k2, 2 + k))
    return V, F


def _brow_visor(rx_r: float, rz_r: float, y0: float, reach: float, droop: float = 0.014,
                ang_half: float = 0.88, thick: float = 0.006, n: int = 21):
    """Smooth curved peak visor welded cleanly around elliptical hat rim."""
    v_ang = [(-ang_half + 2.0 * ang_half * k / (n - 1)) for k in range(n)]
    v_V, v_F = [], []
    for a in v_ang:
        ca, sa = cos(a), sin(a)
        x0, z0 = rx_r * sa, rz_r * ca
        edge_f = max(0.0, cos(a * 0.85)) ** 0.72
        r_ext = reach * edge_f
        v_V.extend([
            (x0 * 0.94, y0 - thick * 0.35, z0 - 0.005),
            (x0 + sa * 0.008, y0 - droop * edge_f - thick * 0.42, z0 + r_ext),
            (x0 + sa * 0.008, y0 - droop * edge_f + thick * 0.42, z0 + r_ext),
            (x0 * 0.94, y0 + thick * 0.65, z0 - 0.005),
        ])
    for k in range(n - 1):
        for i in range(4):
            i2 = (i + 1) % 4
            v_F.append((k * 4 + i, (k + 1) * 4 + i, (k + 1) * 4 + i2, k * 4 + i2))
    v_F.extend([(0, 3, 2, 1), ((n - 1) * 4, (n - 1) * 4 + 1, (n - 1) * 4 + 2, (n - 1) * 4 + 3)])
    return v_V, v_F


def _visor_trim(rx_r: float, rz_r: float, y0: float, reach: float, droop: float = 0.014,
                ang_half: float = 0.86, r_tube: float = 0.0018, n: int = 21):
    """Thin bound edge welt along outer visor perimeter."""
    pts = []
    for k in range(n):
        a = -ang_half + 2.0 * ang_half * k / (n - 1)
        ca, sa = cos(a), sin(a)
        edge_f = max(0.0, cos(a * 0.85)) ** 0.72
        pts.append((rx_r * sa + sa * 0.008, y0 - droop * edge_f, rz_r * ca + reach * edge_f))
    return sweep(pts, r_tube, 6)


def _kepi_hat(A, crown_col: str, band_col: str = "#b82424", piping_col: str = "gold_leaf"):
    """Tailored Vietnamese police / CSGT kepi with top welt piping, dual temple buttons, braided chin cord & Quoc huy star."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.002
    M_hat = M(0, t - 0.062, zc, -0.05, 0, 0)
    # Glossy patent-black lower rim sweatband (28 seg)
    A.add(cyl(1.0, 0.98, 0.018, 28), "plastic_black", M_hat @ M(0, 0.0, 0, 0, 0, 0, 0.086, 1.0, 0.108))
    # Crisp crimson center band
    A.add(cyl(1.01, 0.99, 0.025, 28), band_col, M_hat @ M(0, 0.019, 0, 0, 0, 0, 0.087, 1.0, 0.109))
    # Lower metallic gold collar ring
    A.add(cyl(1.01, 1.01, 0.0040, 28), "gold_leaf", M_hat @ M(0, 0.0075, 0, 0, 0, 0, 0.089, 1.0, 0.111))
    # Upper band divider piping cord
    A.add(cyl(1.01, 1.01, 0.0032, 28), piping_col, M_hat @ M(0, 0.0315, 0, 0, 0, 0, 0.0885, 1.0, 0.1105))
    # Contoured elliptical flared crown with authentic slight forward front lift & rounded crown lip
    cr_prof = [(0.085, 0.030), (0.097, 0.056), (0.103, 0.074), (0.101, 0.080), (0.092, 0.084), (0.0, 0.087)]
    M_cr = M_hat @ M(0, 0, 0.004, -0.05, 0, 0, 0.96, 1.0, 1.13)
    A.add(lathe(cr_prof, 28), crown_col, M_cr)
    # Classic tailored upper-crown oval welt piping cord circling the top crown rim
    top_cord = [(0.102 * sin(2 * pi * k / 28), 0.077, 0.102 * cos(2 * pi * k / 28)) for k in range(29)]
    A.add(sweep(top_cord, 0.0022, 6), piping_col, M_cr)
    # Two-strand metallic gold chin cord anchored to brass temple rosette buttons
    c_ang = [(-1.42 + 2.84 * k / 18) for k in range(19)]
    A.add(sweep([(0.089 * sin(a), 0.011 + 0.002 * abs(a), 0.111 * cos(a)) for a in c_ang], 0.0024, 6), "gold_leaf", M_hat)
    for sx in (1, -1):
        A.add(sphere(0.0042, 8, 6), "gold_leaf", M_hat @ M(sx * 0.0885, 0.014, 0.016, 0, 0, 0, 0.7, 1.0, 1.0))
    # Quoc huy front crest: gold outer laurel wreath + red shield + sharp raised 5-point gold star
    A.add(cyl(0.0145, 0.0145, 0.0045, 18), "gold_leaf", M_hat @ M(0, 0.029, 0.1095, pi / 2 - 0.05, 0, 0, 0.95, 1.0, 1.16))
    A.add(cyl(0.0102, 0.0102, 0.0052, 16), "#c82226", M_hat @ M(0, 0.029, 0.111, pi / 2 - 0.05, 0, 0))
    A.add(_star_emblem(0.0074, 0.0031, 0.0030), "gold_leaf", M_hat @ M(0, 0.029, 0.1142, -0.05, 0, 0))
    # Glossy patent-black curved peak visor + bound welt rim
    A.add(_brow_visor(0.086, 0.108, y0=-0.004, reach=0.045, droop=0.014, ang_half=0.86, thick=0.006, n=21), "plastic_black", M_hat)
    A.add(_visor_trim(0.086, 0.108, y0=-0.004, reach=0.045, droop=0.014, ang_half=0.85, r_tube=0.0017, n=21), "#0e1014", M_hat)


def p_police(A):
    _kepi_hat(A, "#596a42", "#b82424", "gold_leaf")


def p_csgt(A):
    _kepi_hat(A, "#bfa160", "#b82424", "#c82428")


def p_nonla(A):
    """Smooth 36-segment palm-leaf conical hat with woven bamboo crown cap, 20 splints, 14 concentric rings & ruby silk ribbons."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF
    M_nl = M(0, t - 0.092, zc, -0.06, 0, 0)
    # Double-walled smooth 36-seg conical shell with gently rounded rolled outer rim
    prof = [
        (0.0, 0.148),
        (0.050, 0.111),
        (0.100, 0.074),
        (0.150, 0.038),
        (0.198, 0.002),
        (0.2015, -0.003),
        (0.1955, -0.006),
        (0.190, -0.002),
        (0.142, 0.033),
        (0.095, 0.068),
        (0.048, 0.103),
        (0.0, 0.138),
    ]
    A.add(lathe(prof, 36), "leaf_hat", M_nl)
    # Woven darker bamboo apex cap reinforcing cone tip + subtle outer rim ring
    A.add(lathe([(0.0, 0.1505), (0.022, 0.134), (0.019, 0.131), (0.0, 0.146)], 24), "bamboo", M_nl)
    A.add(lathe([(0.197, 0.001), (0.202, -0.003), (0.195, -0.0065), (0.192, -0.003)], 36), "bamboo", M_nl)
    # Snug contoured inner bamboo headband hugging forehead & crown cleanly
    A.add(lathe([(0.076, 0.022), (0.080, 0.022), (0.080, 0.040), (0.076, 0.040)], 24), "bamboo_old",
          M_nl @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    # Delicate concentric inner & outer bamboo hoops (vanh non) + 16 radial palm splints
    for r_in, y_in, dr_in, dy_in in ((0.186, 0.001, 0.0038, 0.0032), (0.148, 0.030, 0.0026, 0.0024), (0.114, 0.055, 0.0022, 0.0020)):
        A.add(lathe([(r_in, y_in - dy_in), (r_in + dr_in, y_in), (r_in, y_in + dy_in)], 28), "bamboo", M_nl)
    L_rib = sqrt(0.196 ** 2 + 0.145 ** 2)
    tilt_rib = atan2(0.196, 0.145)
    for k in range(16):
        a = 2 * pi * (k + 0.5) / 16
        A.add(cyl(0.0016, 0.0010, L_rib, 5), "#c9b277" if k % 2 else "#dcc996",
              M_nl @ M(sin(a) * 0.098, 0.074, cos(a) * 0.098, 0, a, 0) @ M(0, 0, 0.0010, -tilt_rib, 0, 0))
    for k in range(1, 7):
        r = 0.196 * (1 - k / 7.2)
        y_k = 0.145 * k / 7.2
        A.add(lathe([(r + 0.0016, y_k - 0.0018), (r - 0.0018, y_k + 0.0018)], 24), "#ceb67a", M_nl)
    # Ruby-silk chin ribbons anchored inside cone at subtle cord rings + sculpted 2-loop chin bow & tails
    for sx in (1, -1):
        A.add(sphere(0.0042, 8, 6), "#8a2b38", M_nl @ M(sx * 0.088, 0.030, 0.002))
        rib = [
            (sx * 0.083, t - 0.066, zc - 0.003),
            (sx * 0.078, t - 0.118, zc + 0.009),
            (sx * 0.062, t - 0.165, zc + 0.025),
            (sx * 0.033, t - 0.198, zc + 0.042),
            (0.0,        t - 0.212, zc + 0.051),
        ]
        A.add(sweep(rib, 0.0024, 6), "#8e2d3b")
    A.add(sphere(0.0054, 8, 6), "#a23342", M(0.0, t - 0.212, zc + 0.052, 0, 0, 0, 1.2, 0.9, 0.8))
    for sx in (1, -1):
        A.add(_bevel(box(0.012, 0.0055, 0.0032), 0.0010, 2), "#8e2d3b", M(sx * 0.0085, t - 0.211, zc + 0.053, -0.15, sx * 0.20, sx * -0.25))
        A.add(_bevel(box(0.0046, 0.016, 0.0026), 0.0008, 2), "#8e2d3b", M(sx * 0.0065, t - 0.221, zc + 0.051, 0.10, sx * 0.15, sx * 0.28))


def p_hard(A):
    """Smooth 28-seg safety hard hat with contoured wraparound rain-trough brim, beveled spine crest, twin ribs, side slots & harness."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.062, zc, -0.04, 0, 0)
    prof_h = [(0.0, 0.092), (0.040, 0.088), (0.070, 0.069), (0.088, 0.039), (0.094, 0.002),
              (0.087, -0.003), (0.081, 0.034), (0.064, 0.062), (0.036, 0.079), (0.0, 0.083)]
    A.add(lathe(prof_h, 28), "paint", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.21), tint=1)
    # 360-deg wraparound rain-gutter skirt rim (flared slightly outward at base)
    prof_brim = [(0.092, 0.008), (0.0985, 0.001), (0.1005, -0.002), (0.096, -0.004), (0.089, 0.001)]
    A.add(lathe(prof_brim, 28), "paint", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.21), tint=1)
    # Inner dark suspension harness headband & rear ratchet knob
    A.add(cyl(1.0, 1.0, 0.011, 24), "plastic_black", M_sh @ M(0, -0.002, 0, 0, 0, 0, 0.084, 1.0, 0.104))
    A.add(cyl(0.009, 0.009, 0.007, 12), "#30333a", M_sh @ M(0, -0.003, -0.106, pi / 2, 0, 0))
    # Sculpted trapezoidal central spine crest + twin crisp lateral stiffening ribs
    A.add(_bevel(box(0.020, 0.014, 0.168), 0.0045, 2), "paint", M_sh @ M(0, 0.088, 0.002), tint=1)
    for sx in (-1, 1):
        rib = [(sx * 0.032, (0.091) * cos((-0.82 + 1.64 * k / 12) * 0.66),
                (0.112) * sin(-0.82 + 1.64 * k / 12) * 0.85) for k in range(13)]
        A.add(sweep(rib, 0.0042, 6), "paint", M_sh, tint=1)
        # Side accessory / earmuff slots above temples
        A.add(_bevel(box(0.006, 0.010, 0.024), 0.0012, 2), "plastic_black", M_sh @ M(sx * 0.094, 0.007, 0.005))
    # Front centered safety emblem badge
    A.add(_bevel(box(0.020, 0.016, 0.004), 0.0012, 2), "#1f2530", M_sh @ M(0, 0.034, 0.107, -0.26, 0, 0))
    A.add(box(0.012, 0.004, 0.002), "alu", M_sh @ M(0, 0.034, 0.1095, -0.26, 0, 0))
    # Smooth 21-seg welded front peak visor
    A.add(_brow_visor(0.096, 0.116, y0=0.001, reach=0.041, droop=0.011, ang_half=0.86, thick=0.0055, n=21), "paint", M_sh, tint=1)


def p_helmet(A):
    """Smooth 28-seg glossy ABS half-shell motorbike helmet with rubber gasket trim, vents, peak visor & Y-strap buckle."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.065, zc, -0.06, 0, 0)
    prof_out = [(0.0, 0.093), (0.041, 0.087), (0.070, 0.067), (0.086, 0.036), (0.091, 0.0),
                (0.084, -0.003), (0.080, 0.033), (0.064, 0.060), (0.036, 0.079), (0.0, 0.084)]
    A.add(lathe(prof_out, 28), "paint", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.21), tint=1)
    # 360-deg molded matte rubber edge beading gasket + dark EPS inner edge
    A.add(cyl(1.0, 1.0, 0.0085, 28), "rubber", M_sh @ M(0, 0.0015, 0, 0, 0, 0, 0.092, 1.0, 0.1115))
    # Dual recessed upper airflow vents + rear goggle snap loop
    for sx in (1, -1):
        A.add(sweep([(sx * 0.027, 0.067, 0.055), (sx * 0.029, 0.080, 0.027), (sx * 0.029, 0.086, 0.0),
                     (sx * 0.029, 0.078, -0.031), (sx * 0.027, 0.064, -0.056)], 0.0032, 6), "plastic_black", M_sh)
        A.add(_bevel(box(0.011, 0.005, 0.016), 0.0012, 2), "#181a1f", M_sh @ M(sx * 0.028, 0.079, 0.034, 0.35, 0, 0))
    A.add(_bevel(box(0.014, 0.022, 0.007), 0.0015, 2), "steel_dark", M_sh @ M(0, 0.020, -0.109, 0.15, 0, 0))
    # Glossy smoked peak visor + edge welt
    A.add(_brow_visor(0.091, 0.110, y0=0.002, reach=0.036, droop=0.009, ang_half=0.84, thick=0.0055, n=21), "plastic_black", M_sh)
    # Dual Y-harness ear straps merging under jaw into red quick-release clasp
    for sx in (1, -1):
        ch_front = [
            (sx * 0.082, t - 0.078, zc + 0.020),
            (sx * 0.080, t - 0.124, zc + 0.018),
            (sx * 0.063, t - 0.165, zc + 0.030),
            (sx * 0.035, t - 0.196, zc + 0.043),
            (0.0,        t - 0.206, zc + 0.049),
        ]
        ch_rear = [
            (sx * 0.082, t - 0.080, zc - 0.022),
            (sx * 0.078, t - 0.126, zc + 0.012),
        ]
        A.add(sweep(ch_front, 0.0028, 6), "#1d1f24")
        A.add(sweep(ch_rear, 0.0025, 6), "#1d1f24")
    A.add(_bevel(box(0.021, 0.0085, 0.012), 0.0015, 2), "plastic_black", M(0.0, t - 0.206, zc + 0.049, -0.32, 0, 0))
    A.add(_bevel(box(0.008, 0.0065, 0.013), 0.0010, 2), "plastic_red", M(0.0, t - 0.206, zc + 0.050, -0.32, 0, 0))


def p_helmet_34(A):
    """Smooth 28-seg wraparound 3/4 motorbike helmet with jaw skirt, rubber gasket, glass flip visor, chrome pivots & Y-strap."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.068, zc, -0.04, 0, 0)
    prof_34 = [(0.0, 0.095), (0.043, 0.089), (0.074, 0.068), (0.090, 0.034), (0.094, 0.0),
               (0.088, -0.004), (0.083, 0.031), (0.068, 0.062), (0.039, 0.081), (0.0, 0.087)]
    A.add(lathe(prof_34, 28), "paint", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.21), tint=1)
    prof_liner = [(0.0840, 0.0038), (0.0865, 0.0024), (0.0898, 0.0024), (0.0916, 0.0038), (0.0916, 0.0068), (0.0845, 0.0068)]
    A.add(lathe(prof_liner, 28), "rubber", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.20))
    n_ang = 21
    angs = np.linspace(-1.82, 1.82, n_ang)
    for is_liner in (False, True):
        rows_sk = (0.0, 0.52, 1.0)
        V_sk, F_sk = [], []
        for u_r in rows_sk:
            for a_s in angs:
                aa = abs(a_s)
                ear_w = exp(-((aa - 1.18) / 0.44) ** 2)
                front_t = float(np.clip((1.82 - aa) / 0.36, 0.0, 1.0))
                drop = -0.008 + (0.032 + 0.020 * ear_w) * front_t * u_r
                in_tuck = 1.0 - (0.065 + 0.035 * ear_w) * (u_r ** 1.15) * front_t
                rx_base = (0.088 if is_liner else 0.094) * in_tuck
                rz_base = (0.109 if is_liner else 0.114) * (1.0 - 0.025 * u_r * front_t)
                phi = pi + a_s
                V_sk.append((rx_base * sin(phi), -drop, rz_base * cos(phi)))
        n_v = len(V_sk)
        off_t = 0.0045 if is_liner else 0.0050
        V_in = [(p[0] * (1.0 - off_t / 0.09), p[1] + 0.001, p[2] * (1.0 - off_t / 0.11)) for p in V_sk]
        V_all = V_sk + V_in
        nr = len(rows_sk)
        for kr in range(nr - 1):
            for ka in range(n_ang - 1):
                i0 = kr * n_ang + ka
                F_sk.append((i0, i0 + 1, i0 + n_ang + 1, i0 + n_ang))
                F_sk.append((i0 + n_v, i0 + n_ang + n_v, i0 + n_ang + 1 + n_v, i0 + 1 + n_v))
        for ka in range(n_ang - 1):
            b0 = (nr - 1) * n_ang + ka
            F_sk.append((b0, b0 + 1, b0 + 1 + n_v, b0 + n_v))
        A.add((V_all, F_sk), "rubber" if is_liner else "paint", M_sh, tint=(0 if is_liner else 1))
    # Smooth 21-seg dark smoked polycarbonate flip shield + chrome temple pivot discs
    n_vis = 21
    v_ang = [(-0.92 + 1.84 * k / (n_vis - 1)) for k in range(n_vis)]
    v_V, v_F = [], []
    rx_s, rz_s = 0.098, 0.118
    for a in v_ang:
        ca, sa = cos(a), sin(a)
        arch = max(0.0, ca) ** 0.72
        x, z = rx_s * sa, rz_s * ca
        v_V.extend([
            (x * 1.03, -0.0045 + 0.0065 * (1.0 - arch), z * 1.03),
            (x * 0.99, 0.013 + 0.017 * arch, z * 1.01 - 0.003),
            (x * 0.96, 0.013 + 0.017 * arch, z * 0.98 - 0.003),
            (x * 0.99, -0.0045 + 0.0065 * (1.0 - arch), z * 0.99),
        ])
    for k in range(n_vis - 1):
        for i in range(4):
            i2 = (i + 1) % 4
            v_F.append((k * 4 + i, (k + 1) * 4 + i, (k + 1) * 4 + i2, k * 4 + i2))
    last = (n_vis - 1) * 4
    v_F.extend([(0, 3, 2, 1), (last, last + 1, last + 2, last + 3)])
    A.add((v_V, v_F), "glass", M_sh)
    for sx in (1, -1):
        A.add(cyl(0.010, 0.010, 0.005, 14), "chrome", M_sh @ M(sx * 0.095, 0.008, 0.022, 0, 0, pi / 2))
        ch_str = [
            (sx * 0.083, t - 0.104, zc + 0.004),
            (sx * 0.078, t - 0.132, zc + 0.016),
            (sx * 0.062, t - 0.168, zc + 0.031),
            (sx * 0.034, t - 0.197, zc + 0.043),
            (0.0,        t - 0.206, zc + 0.048),
        ]
        A.add(sweep(ch_str, 0.0028, 6), "#1d1f24")
    # Rear safety reflector badge
    A.add(_bevel(box(0.024, 0.008, 0.004), 0.001, 2), "lens_red", M_sh @ M(0, 0.004, -0.115))
    A.add(_bevel(box(0.021, 0.0085, 0.012), 0.0015, 2), "plastic_black", M(0.0, t - 0.206, zc + 0.048, -0.32, 0, 0))
    A.add(_bevel(box(0.008, 0.0065, 0.013), 0.0010, 2), "plastic_red", M(0.0, t - 0.206, zc + 0.049, -0.32, 0, 0))


def p_chef(A):
    """Tailored crisp cotton chef toque with stitched lower headband, rear overlap seam & 18 vertical billows."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.062, zc, -0.03, 0, 0)
    # Crisp lower stiff headband + subtle upper/lower piping seams
    A.add(cyl(1.0, 1.0, 0.032, 32), "#ebe9e2", M_sh @ M(0, 0.014, 0, 0, 0, 0, 0.088, 1.0, 0.109))
    A.add(cyl(1.0, 1.0, 0.003, 32), "#d6d2c8", M_sh @ M(0, 0.029, 0, 0, 0, 0, 0.089, 1.0, 0.110))
    A.add(_bevel(box(0.018, 0.026, 0.004), 0.001, 2), "#dfdcd3", M_sh @ M(0, 0.014, -0.108))
    prof_c = [
        (0.087, 0.028, 0.0),
        (0.092, 0.056, 0.048),
        (0.093, 0.088, 0.058),
        (0.078, 0.108, 0.040),
        (0.048, 0.116, 0.014),
        (0.0,   0.119, 0.0),
    ]
    n_seg = 36
    cV, cF = [], []
    for k_r, (rad_c, y_c, amp) in enumerate(prof_c):
        if k_r == len(prof_c) - 1:
            c_top = len(cV)
            cV.append((0.0, y_c, 0.0))
        else:
            for j_s in range(n_seg):
                a_c = 2 * pi * j_s / n_seg
                r_pl = rad_c * (1.0 + amp * cos(18 * a_c))
                cV.append((r_pl * sin(a_c), y_c, r_pl * 1.22 * cos(a_c)))
    for k_r in range(len(prof_c) - 2):
        for j_s in range(n_seg):
            j2 = (j_s + 1) % n_seg
            i0 = k_r * n_seg
            cF.append((i0 + j_s, i0 + j2, i0 + n_seg + j2, i0 + n_seg + j_s))
    last_r = (len(prof_c) - 2) * n_seg
    for j_s in range(n_seg):
        cF.append((last_r + j_s, last_r + (j_s + 1) % n_seg, c_top))
    A.add((cV, cF), "#f7f6f2", M_sh)


def p_sunhat(A):
    """Smooth 32-seg safari/boonie sunhat with pinched crown, softly undulating bound brim, brass eyelets & wooden toggle."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.062, zc, -0.05, 0, 0)
    n_seg = 32
    angs = [2 * pi * k / n_seg for k in range(n_seg)]
    # Sculpted pinched crown & subtly waving wide brim (double-walled manifold)
    rings = [
        (0.156, -0.022, 1.0),
        (0.125, -0.008, 0.55),
        (0.094, 0.002, 0.05),
        (0.091, 0.048, 0.0),
        (0.076, 0.079, 0.0),
    ]
    V_s, F_s = [], []
    for k_r, (r_b, y_b, wave_k) in enumerate(rings):
        for a in angs:
            ca, sa = cos(a), sin(a)
            wave_y = (-0.004 * cos(2.0 * a) + 0.0025 * sin(3.0 * a)) * wave_k
            # Subtle crown center pinch at upper crown ring
            pinch = -0.006 * max(0.0, ca) * (1.0 - abs(sa)) if k_r == len(rings) - 1 else 0.0
            rx = r_b * (0.94 if (k_r >= len(rings) - 1 and ca > 0.2) else 1.0)
            V_s.append((rx * sa, y_b + wave_y + pinch, r_b * 1.24 * ca))
    for k_r in range(len(rings) - 1):
        for j in range(n_seg):
            j2 = (j + 1) % n_seg
            i0 = k_r * n_seg
            F_s.append((i0 + j, i0 + j2, i0 + n_seg + j2, i0 + n_seg + j))
    # Gently indented top crown dip
    c_mid = len(V_s)
    V_s.append((0.0, 0.083, 0.0))
    last = (len(rings) - 1) * n_seg
    for j in range(n_seg):
        F_s.append((last + j, last + (j + 1) % n_seg, c_mid))
    A.add((V_s, F_s), "bamboo", M_sh)
    # Shaded brim underside + bound edge tape
    A.add(lathe([(0.089, -0.001), (0.155, -0.022)], 32), "#b89a64", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    A.add(lathe([(0.153, -0.021), (0.157, -0.0225), (0.154, -0.024)], 32), "#b4945c", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    # Dark espresso ribbon band + side brass ventilation grommets
    A.add(lathe([(0.0945, 0.002), (0.094, 0.018)], 32), "#3a2e24", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    for sx in (1, -1):
        for dz_g in (-0.018, 0.020):
            A.add(cyl(0.0042, 0.0042, 0.004, 10), "gold_leaf", M_sh @ M(sx * 0.088, 0.052, dz_g, 0, 0, pi / 2))
            A.add(cyl(0.0026, 0.0026, 0.005, 8), "#1f1d19", M_sh @ M(sx * 0.0885, 0.052, dz_g, 0, 0, pi / 2))
    # Smooth braided chin cord + wooden barrel toggle
    cord_pts = [
        (0.086, t - 0.062, zc + 0.012),
        (0.079, t - 0.120, zc + 0.028),
        (0.060, t - 0.174, zc + 0.045),
        (0.000, t - 0.215, zc + 0.057),
        (-0.060, t - 0.174, zc + 0.045),
        (-0.079, t - 0.120, zc + 0.028),
        (-0.086, t - 0.062, zc + 0.012),
    ]
    pts_c = np.asarray(cord_pts, dtype=float)
    n_cp, seg_c, r_c = len(pts_c), 10, 0.0021
    Vc, Fc = [], []
    for i in range(n_cp):
        tg = pts_c[min(n_cp - 1, i + 1)] - pts_c[max(0, i - 1)]
        tg /= max(np.linalg.norm(tg), 1e-9)
        up = np.array([0.0, 0.0, 1.0]) if abs(tg[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
        b1 = np.cross(tg, up); b1 /= max(np.linalg.norm(b1), 1e-9)
        b2 = np.cross(tg, b1)
        for s in range(seg_c):
            a = 2.0 * pi * s / seg_c
            fl = r_c * (1.0 + 0.08 * cos(3.0 * a + i * 1.45))
            Vc.append(tuple(pts_c[i] + b1 * (fl * cos(a)) + b2 * (fl * sin(a))))
    for i in range(n_cp - 1):
        for s in range(seg_c):
            s2 = (s + 1) % seg_c
            Fc.append((i * seg_c + s, i * seg_c + s2, (i + 1) * seg_c + s2, (i + 1) * seg_c + s))
    A.add((Vc, Fc), "#7b6548")
    A.add(sphere(0.0046, 10, 6), "wood_dark", M(0.0, t - 0.215, zc + 0.057, 0.15, 0, 0, 1.0, 1.45, 0.92))


def p_cap(A):
    """Tailored 6-panel baseball cap with seam cords, stitched eyelets, fabric crown button, rear strap buckle & pre-curved peak."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.064, zc, -0.05, 0, 0)
    prof_cap = [(0.0, 0.095), (0.041, 0.090), (0.070, 0.070), (0.086, 0.036), (0.090, 0.0),
                (0.083, -0.002), (0.079, 0.029), (0.062, 0.058), (0.0, 0.079)]
    A.add(lathe(prof_cap, 24), "paint_matte", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24), tint=1)
    # Sweatband lining & covered top crown squatchee button
    A.add(cyl(1.0, 1.0, 0.006, 24), "plastic_black", M_sh @ M(0, 0.0, 0, 0, 0, 0, 0.088, 1.0, 0.109))
    A.add(sphere(0.0072, 12, 6), "paint_matte", M_sh @ M(0, 0.0965, 0, 0, 0, 0, 1.0, 0.62, 1.0), tint=1)
    # 6 subtle radiating panel seam ribs + 6 ventilation eyelets near upper crown
    for k in range(6):
        a = 2 * pi * k / 6.0 + pi / 6.0
        ca, sa = cos(a), sin(a)
        seam_pts = [(r * sa, y, r * 1.24 * ca) for r, y in ((0.089, 0.004), (0.085, 0.038), (0.069, 0.071), (0.041, 0.0905), (0.008, 0.0955))]
        A.add(sweep(seam_pts, 0.0012, 5), "paint_matte", M_sh, tint=1)
        am = a + pi / 6.0
        A.add(cyl(0.0032, 0.0032, 0.003, 8), "#222428", M_sh @ M(0.054 * sin(am), 0.083, 0.054 * 1.24 * cos(am), 0.55 * cos(am), 0, -0.55 * sin(am)))
    # Rear adjustment strap + brushed aluminum slide clasp
    A.add(_bevel(box(0.034, 0.011, 0.006), 0.001, 2), "paint_matte", M_sh @ M(0, 0.009, -0.1095), tint=1)
    A.add(_bevel(box(0.010, 0.014, 0.007), 0.001, 2), "alu", M_sh @ M(-0.004, 0.009, -0.1105))
    # Pre-curved peak visor + under-visor anti-glare lining + rim stitch trim
    A.add(_brow_visor(0.089, 0.110, y0=0.001, reach=0.057, droop=0.012, ang_half=0.82, thick=0.0052, n=21), "paint_matte", M_sh, tint=1)
    A.add(_visor_trim(0.089, 0.110, y0=0.001, reach=0.057, droop=0.012, ang_half=0.81, r_tube=0.0013, n=21), "paint_matte", M_sh, tint=1)


def p_military(A):
    """Smooth 24-seg QĐND pith helmet with contoured manifold brim, leather hatband, strap & gold-bordered red star."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.062, zc, -0.04, 0, 0)
    n_seg = 24
    angs = [2 * pi * k / n_seg for k in range(n_seg)]
    V_m, F_m = [], []
    crown_rings = (
        (0.030, 0.036, 0.086),
        (0.062, 0.074, 0.068),
        (0.082, 0.098, 0.042),
        (0.089, 0.107, 0.016),
        (0.090, 0.109, 0.007),
    )
    for rx_r, rz_r, y_r in crown_rings:
        for a in angs:
            V_m.append((rx_r * sin(a), y_r, rz_r * cos(a)))
    brim_spec = (
        (0.111, 0.132, -0.002, -0.005),
        (0.116, 0.138, -0.006, -0.005),
        (0.113, 0.135, -0.009, -0.005),
        (0.086, 0.105, 0.004,  -0.001),
    )
    for rx_b, rz_b, y_b, fb_dip in brim_spec:
        for a in angs:
            ca2 = cos(a) * cos(a)
            V_m.append((rx_b * sin(a), y_b + fb_dip * ca2, rz_b * cos(a)))
    n_rings = len(crown_rings) + len(brim_spec)
    for r in range(n_rings - 1):
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            i0 = r * n_seg
            F_m.append((i0 + k, i0 + k2, i0 + n_seg + k2, i0 + n_seg + k))
    top_i = len(V_m)
    V_m.append((0.0, 0.090, 0.0))
    for k in range(n_seg):
        F_m.append((k, (k + 1) % n_seg, top_i))
    A.add((V_m, F_m), "#4e5d3a", M_sh)
    A.add(cyl(1.0, 1.0, 0.0095, n_seg), "vinyl", M_sh @ M(0, 0.011, 0, 0, 0, 0, 0.091, 1.0, 0.110))
    A.add(cyl(0.007, 0.007, 0.006, 12), "#3e4a2e", M_sh @ M(0, 0.090, 0))
    A.add(cyl(0.0135, 0.0135, 0.0042, 16), "#d62828", M_sh @ M(0, 0.036, 0.1045, pi / 2 - 0.18, 0, 0))
    A.add(_star_emblem(0.0075, 0.0031, 0.0028), "gold_leaf", M_sh @ M(0, 0.036, 0.1072, -0.18, 0, 0))
    c_ang = [(-0.88 + 1.76 * k / 12) for k in range(13)]
    A.add(sweep([(0.095 * sin(a), 0.008, 0.114 * cos(a)) for a in c_ang], 0.0026, 6), "vinyl", M_sh)


def p_militia(A):
    """Smooth 24-seg DQTV navy peaked field cap with crisp metallic square badge & centered star."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.002
    M_sh = M(0, t - 0.063, zc, -0.04, 0, 0)
    prof_g = [(0.089, 0.0), (0.087, 0.036), (0.076, 0.066), (0.058, 0.079), (0.0, 0.082)]
    A.add(lathe(prof_g, 24), "#1f3256", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.24))
    A.add(cyl(1.0, 1.0, 0.012, 24), "#172542", M_sh @ M(0, 0.005, 0, 0, 0, 0, 0.090, 1.0, 0.111))
    A.add(_brow_visor(0.089, 0.110, y0=0.001, reach=0.048, droop=0.012, ang_half=0.84, thick=0.0055, n=21), "#152238", M_sh)
    A.add(_bevel(box(0.022, 0.022, 0.004), 0.0015, 2), "gold_leaf", M_sh @ M(0.0, 0.035, 0.106, -0.14, 0, 0))
    A.add(_bevel(box(0.017, 0.017, 0.004), 0.0012, 2), "#1b3466", M_sh @ M(0.0, 0.035, 0.108, -0.14, 0, 0))
    A.add(_star_emblem(0.0068, 0.0028, 0.0025), "gold_leaf", M_sh @ M(0.0, 0.035, 0.1105, -0.14, 0, 0))


def p_fire(A):
    """Smooth 24-seg PCCC crimson firefighting helmet with duck-tail brim, reflective band, Nomex shroud & shield."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.063, zc, -0.04, 0, 0)
    n_seg = 24
    angs = [2 * pi * k / n_seg for k in range(n_seg)]
    V_f, F_f = [], []
    dome_rings = ((0.034, 0.040, 0.092), (0.068, 0.080, 0.073), (0.088, 0.104, 0.044), (0.094, 0.111, 0.012))
    for rx_r, rz_r, y_r in dome_rings:
        for a in angs:
            V_f.append((rx_r * sin(a), y_r, rz_r * cos(a)))
    for step_b in range(4):
        for a in angs:
            ca, sa = cos(a), sin(a)
            rear_k = max(0.0, -ca) ** 1.35
            front_k = max(0.0, ca) ** 1.2
            if step_b == 0:
                rx_b, rz_b, y_b = 0.106 + 0.008 * rear_k, 0.123 + 0.015 * rear_k + 0.004 * front_k, 0.002 + 0.002 * front_k - 0.012 * rear_k
            elif step_b == 1:
                rx_b, rz_b, y_b = 0.110 + 0.010 * rear_k, 0.127 + 0.018 * rear_k + 0.005 * front_k, -0.001 + 0.002 * front_k - 0.015 * rear_k
            elif step_b == 2:
                rx_b, rz_b, y_b = 0.107 + 0.009 * rear_k, 0.124 + 0.016 * rear_k + 0.004 * front_k, -0.004 + 0.002 * front_k - 0.017 * rear_k
            else:
                rx_b, rz_b, y_b = 0.088, 0.106, 0.005 - 0.007 * rear_k
            V_f.append((rx_b * sa, y_b, rz_b * ca))
    n_rings = len(dome_rings) + 4
    for r in range(n_rings - 1):
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            i0 = r * n_seg
            F_f.append((i0 + k, i0 + k2, i0 + n_seg + k2, i0 + n_seg + k))
    top_i = len(V_f)
    V_f.append((0.0, 0.097, 0.0))
    for k in range(n_seg):
        F_f.append((k, (k + 1) % n_seg, top_i))
    A.add((V_f, F_f), "plastic_red", M_sh)
    A.add(_bevel(box(0.019, 0.023, 0.160), 0.005, 2), "#b01f1c", M_sh @ M(0, 0.088, 0))
    A.add(cyl(1.01, 0.99, 0.0095, n_seg), "#e8d430", M_sh @ M(0, 0.019, 0, 0, 0, 0, 0.095, 1.0, 0.112))
    sh_ang = [pi + (-1.70 + 3.40 * k / 12) for k in range(13)]
    sh_V, sh_F = [], []
    for k_r, (ry, rx_n, rz_n) in enumerate(((-0.005, 0.093, 0.111), (-0.038, 0.102, 0.120), (-0.075, 0.110, 0.128))):
        for a_s in sh_ang:
            sh_V.append((rx_n * sin(a_s), ry, rz_n * cos(a_s)))
    for k_r in range(2):
        for k_c in range(12):
            i0 = k_r * 13 + k_c
            sh_F.append((i0, i0 + 1, i0 + 14, i0 + 13))
    sh_n = len(sh_V)
    sh_V = [(p[0] * 1.02, p[1], p[2] * 1.02) for p in sh_V] + [(p[0] * 0.96, p[1], p[2] * 0.96) for p in sh_V]
    sh_F = sh_F + [tuple(i + sh_n for i in reversed(f)) for f in sh_F]
    for k_c in range(12):
        b0, b1 = 26 + k_c, 26 + k_c + 1
        sh_F.append((b0, b0 + sh_n, b1 + sh_n, b1))
    A.add((sh_V, sh_F), "rubber", M_sh)
    A.add(_brow_visor(0.095, 0.115, y0=-0.001, reach=0.038, droop=0.013, ang_half=0.86, thick=0.0050, n=21), "glass", M_sh)


def p_surgical(A):
    """Smooth 28-seg surgical scrub cap with sky-blue trim band & contoured rear bun pouch."""
    A.pbr = True
    t, zc = _HEAD_TOP, _HEAD_Z_REF - 0.003
    M_sh = M(0, t - 0.065, zc, -0.05, 0, 0)
    prof_s = [(0.088, 0.0), (0.087, 0.032), (0.076, 0.060), (0.048, 0.077), (0.0, 0.081)]
    A.add(lathe(prof_s, 28), "#f5f7f9", M_sh @ M(0, 0, 0, 0, 0, 0, 1.0, 1.0, 1.26))
    A.add(cyl(1.0, 1.0, 0.015, 28), "#4e98c8", M_sh @ M(0, 0.006, 0, 0, 0, 0, 0.089, 1.0, 0.112))
    A.add(sphere(0.050, 16, 10), "#f5f7f9", M_sh @ M(0, 0.002, -0.086, 0, 0, 0, 0.96, 0.88, 0.88))


HEAD_PROP_BUILDERS = {
    "hat_nonla": p_nonla,
    "hat_helmet": p_helmet,
    "hat_helmet_34": p_helmet_34,
    "hat_cap": p_cap,
    "hat_police": p_police,
    "hat_csgt": p_csgt,
    "hat_military": p_military,
    "hat_militia": p_militia,
    "hat_hard": p_hard,
    "hat_fire": p_fire,
    "hat_chef": p_chef,
    "hat_surgical": p_surgical,
    "hat_sunhat": p_sunhat,
}
