#!/usr/bin/env python3
"""Per-character 64 unique 3D facial morph profiles for Vietnamese NPCs.

Designed so:
- Every one of the 64 NPCs in ``CHARS`` receives a distinct anatomical cranial/facial silhouette
  (face shape, cheekbones, jaw width, chin height/prominence, nose bridge/width/tip,
  eyes/epicanthus/eyefold/tilt/under-eye bags, brow ridge, lip thickness/width/laugh-lines).
- A smooth spatial mask clamps all displacements strictly to 0.0 on the upper skull/crown
  (``y >= HEAD_TOP + dy - 0.065``), back of head / ears (``z <= 0.025``), and neck-to-torso
  seam (``W18['head'] <= 0.55``) so ``hat_fit`` crown clearances and collars never fail.
"""

from __future__ import annotations

import numpy as np

# Shorthand pair keys -> (positive MakeHuman target pair, negative MakeHuman target pair).
# Bilateral cheek/eye keys expand symmetrically to l-* and r-* targets.
_SHORTHAND_PAIRS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    # Face silhouette / fullness / age
    "oval": (("head/head-oval",), ()),
    "round": (("head/head-round",), ()),
    "square": (("head/head-square",), ()),
    "diamond": (("head/head-diamond",), ()),
    "rect": (("head/head-rectangular",), ()),
    "tri": (("head/head-triangular",), ()),
    "invtri": (("head/head-invertedtriangular",), ()),
    "fat": (("head/head-fat-incr",), ("head/head-fat-decr",)),
    "face_age": (("head/head-age-incr",), ("head/head-age-decr",)),
    "face_w": (("head/head-scale-horiz-incr",), ("head/head-scale-horiz-decr",)),
    # Chin & jaw
    "chin_w": (("chin/chin-width-incr",), ("chin/chin-width-decr",)),
    "chin_h": (("chin/chin-height-incr",), ("chin/chin-height-decr",)),
    "chin_prom": (("chin/chin-prominent-incr",), ("chin/chin-prominent-decr",)),
    "chin_prog": (("chin/chin-prognathism-incr",), ("chin/chin-prognathism-decr",)),
    "jaw_bones": (("chin/chin-bones-incr",), ("chin/chin-bones-decr",)),
    "jaw_drop": (("chin/chin-jaw-drop-incr",), ("chin/chin-jaw-drop-decr",)),
    "chin_cleft": (("chin/chin-cleft-incr",), ()),
    # Cheeks (bilateral)
    "cheek_bones": (
        ("cheek/l-cheek-bones-incr", "cheek/r-cheek-bones-incr"),
        ("cheek/l-cheek-bones-decr", "cheek/r-cheek-bones-decr"),
    ),
    "cheek_vol": (
        ("cheek/l-cheek-volume-incr", "cheek/r-cheek-volume-incr"),
        ("cheek/l-cheek-volume-decr", "cheek/r-cheek-volume-decr"),
    ),
    "cheek_y": (
        ("cheek/l-cheek-trans-up", "cheek/r-cheek-trans-up"),
        ("cheek/l-cheek-trans-down", "cheek/r-cheek-trans-down"),
    ),
    # Nose
    "nose_bridge_w": (("nose/nose-width1-incr",), ("nose/nose-width1-decr",)),
    "nose_mid_w": (("nose/nose-width2-incr",), ("nose/nose-width2-decr",)),
    "nose_tip_w": (("nose/nose-width3-incr",), ("nose/nose-width3-decr",)),
    "nose_nostril": (("nose/nose-nostrils-width-incr",), ("nose/nose-nostrils-width-decr",)),
    "nose_depth": (("nose/nose-scale-depth-incr",), ("nose/nose-scale-depth-decr",)),
    "nose_len": (("nose/nose-scale-vert-incr",), ("nose/nose-scale-vert-decr",)),
    "nose_tip_up": (("nose/nose-point-up",), ("nose/nose-point-down",)),
    "nose_convex": (("nose/nose-curve-convex",), ("nose/nose-curve-concave",)),
    "nose_hump": (("nose/nose-hump-incr",), ()),
    # Eyes (bilateral)
    "eye_scale": (
        ("eyes/l-eye-scale-incr", "eyes/r-eye-scale-incr"),
        ("eyes/l-eye-scale-decr", "eyes/r-eye-scale-decr"),
    ),
    "eye_open": (
        ("eyes/l-eye-height2-incr", "eyes/r-eye-height2-incr"),
        ("eyes/l-eye-height2-decr", "eyes/r-eye-height2-decr"),
    ),
    "eye_space": (
        ("eyes/l-eye-trans-out", "eyes/r-eye-trans-out"),
        ("eyes/l-eye-trans-in", "eyes/r-eye-trans-in"),
    ),
    "eye_y": (
        ("eyes/l-eye-trans-up", "eyes/r-eye-trans-up"),
        ("eyes/l-eye-trans-down", "eyes/r-eye-trans-down"),
    ),
    "eye_tilt": (
        ("eyes/l-eye-corner2-up", "eyes/r-eye-corner2-up"),
        ("eyes/l-eye-corner2-down", "eyes/r-eye-corner2-down"),
    ),
    "eye_epi": (
        ("eyes/l-eye-epicanthus-in", "eyes/r-eye-epicanthus-in"),
        ("eyes/l-eye-epicanthus-out", "eyes/r-eye-epicanthus-out"),
    ),
    "eye_fold": (
        ("eyes/l-eye-eyefold-up", "eyes/r-eye-eyefold-up"),
        ("eyes/l-eye-eyefold-down", "eyes/r-eye-eyefold-down"),
    ),
    "eye_bag": (
        ("eyes/l-eye-bag-incr", "eyes/r-eye-bag-incr"),
        ("eyes/l-eye-bag-decr", "eyes/r-eye-bag-decr"),
    ),
    # Eyebrows
    "brow_tilt": (("eyebrows/eyebrows-angle-up",), ("eyebrows/eyebrows-angle-down",)),
    "brow_y": (("eyebrows/eyebrows-trans-up",), ("eyebrows/eyebrows-trans-down",)),
    # Mouth & lips
    "mouth_w": (("mouth/mouth-scale-horiz-incr",), ("mouth/mouth-scale-horiz-decr",)),
    "mouth_h": (("mouth/mouth-scale-vert-incr",), ("mouth/mouth-scale-vert-decr",)),
    "lip_up": (("mouth/mouth-upperlip-volume-incr",), ("mouth/mouth-upperlip-volume-decr",)),
    "lip_lo": (("mouth/mouth-lowerlip-volume-incr",), ("mouth/mouth-lowerlip-volume-decr",)),
    "smile": (("mouth/mouth-angles-up",), ("mouth/mouth-angles-down",)),
    "laugh_lines": (("mouth/mouth-laugh-lines-in",), ("mouth/mouth-laugh-lines-out",)),
    "mouth_y": (("mouth/mouth-trans-up",), ("mouth/mouth-trans-down",)),
}


def _expand_targets(spec: dict[str, float]) -> dict[str, float]:
    out: dict[str, float] = {}
    for key, val in spec.items():
        w = float(val)
        if abs(w) < 1e-4:
            continue
        if "/" in key:
            out[key] = out.get(key, 0.0) + w
            continue
        pair = _SHORTHAND_PAIRS.get(key)
        if pair is None:
            raise KeyError(f"Unknown face morph shorthand: {key}")
        pos_list, neg_list = pair
        if w > 0.0:
            for t in pos_list:
                out[t] = out.get(t, 0.0) + w
        elif neg_list:
            for t in neg_list:
                out[t] = out.get(t, 0.0) + (-w)
        else:
            for t in pos_list:
                out[t] = out.get(t, 0.0) + w
    return out


def _p(
    brows: float = 0.62,
    beard: float = 0.0,
    aged: bool = False,
    **morphs: float,
) -> dict[str, object]:
    return {
        "brows": float(brows),
        "beard": float(beard),
        "aged": bool(aged),
        "targets": _expand_targets(morphs),
    }


# 64 bespoke facial profiles keyed 1:1 by CHARS character ID.
NPC_FACE_PROFILES: dict[str, dict[str, object]] = {
    # --- Core urban / rural everyday ---
    "man": _p(brows=0.68, oval=0.45, chin_w=0.22, chin_h=0.28, cheek_bones=0.20, eye_scale=0.18, eye_fold=0.26, nose_depth=0.24, mouth_w=0.18),
    "woman": _p(brows=0.56, oval=0.55, cheek_vol=0.42, chin_w=-0.34, chin_h=-0.22, eye_scale=0.38, eye_open=0.26, nose_tip_w=-0.24, lip_lo=0.24, smile=0.28, mouth_y=0.14),
    "aodai": _p(brows=0.54, invtri=0.48, oval=0.28, cheek_bones=0.36, cheek_vol=-0.16, chin_w=-0.40, chin_h=0.26, eye_scale=0.30, eye_tilt=0.26, nose_bridge_w=-0.26, lip_up=0.30, lip_lo=0.30, smile=0.15),
    "farmer": _p(brows=0.72, beard=0.18, rect=0.45, jaw_bones=0.46, cheek_bones=0.44, fat=-0.30, chin_w=0.22, nose_bridge_w=0.30, nose_nostril=0.28, eye_open=-0.22, eye_bag=0.30, laugh_lines=0.40),
    "vendor": _p(brows=0.60, round=0.55, cheek_vol=0.50, fat=0.30, chin_w=0.24, nose_tip_w=0.28, nose_nostril=0.24, eye_fold=-0.22, smile=0.42, laugh_lines=0.32, lip_up=0.22),
    "office": _p(brows=0.65, rect=0.35, oval=0.25, chin_w=-0.30, chin_h=0.30, cheek_vol=-0.24, nose_len=0.28, nose_depth=0.30, eye_space=-0.26, brow_tilt=-0.18, mouth_w=-0.24),
    "worker": _p(brows=0.76, beard=0.22, square=0.60, jaw_bones=0.60, chin_w=0.52, chin_prom=0.34, nose_bridge_w=0.40, nose_nostril=0.36, brow_y=-0.28, brow_tilt=-0.26, mouth_w=0.26),
    "elder": _p(brows=0.40, aged=True, oval=0.32, face_age=0.68, cheek_vol=-0.42, cheek_bones=0.46, fat=-0.32, chin_h=-0.18, eye_bag=0.68, eye_open=-0.24, laugh_lines=0.68, lip_up=-0.30, smile=0.24),
    "farmer_f": _p(brows=0.62, diamond=0.38, cheek_bones=0.54, fat=-0.24, chin_h=0.22, jaw_bones=0.24, nose_nostril=0.28, eye_epi=0.24, eye_fold=-0.26, laugh_lines=0.32, lip_lo=0.22),
    "office_f": _p(brows=0.55, invtri=0.40, face_w=-0.24, chin_w=-0.38, chin_h=0.28, cheek_vol=-0.26, eye_scale=0.22, nose_bridge_w=-0.28, nose_depth=0.26, brow_tilt=0.22, mouth_w=-0.24),
    "rider": _p(brows=0.70, beard=0.14, square=0.32, chin_w=0.34, jaw_drop=0.36, cheek_vol=0.32, cheek_y=-0.24, nose_mid_w=0.30, eye_open=-0.26, brow_y=-0.22, smile=-0.18),
    "child": _p(brows=0.48, round=0.60, face_age=-0.50, cheek_vol=0.58, chin_h=-0.40, chin_w=-0.26, nose_depth=-0.38, nose_len=-0.34, nose_tip_up=0.30, eye_scale=0.48, eye_open=0.30, mouth_w=-0.24, lip_lo=0.22),
    "pyjama_f": _p(brows=0.58, round=0.42, cheek_vol=0.46, chin_w=0.30, chin_h=-0.26, cheek_y=-0.22, eye_epi=0.28, eye_fold=-0.24, nose_tip_up=0.24, smile=0.38),
    "sunjacket_f": _p(brows=0.64, tri=0.35, chin_w=-0.30, cheek_bones=0.42, cheek_vol=-0.22, jaw_bones=0.22, eye_tilt=0.32, nose_len=0.26, brow_tilt=-0.22, lip_up=0.20, smile=-0.16),
    "shorts_m": _p(brows=0.66, beard=0.16, round=0.36, cheek_vol=0.34, chin_cleft=0.32, chin_prom=0.24, nose_tip_w=0.30, eye_space=0.26, smile=0.30, laugh_lines=0.22),
    "elder_m": _p(brows=0.46, beard=0.26, aged=True, rect=0.50, face_age=0.72, cheek_vol=-0.46, cheek_bones=0.40, chin_h=0.30, eye_bag=0.72, eye_open=-0.30, laugh_lines=0.72, mouth_h=-0.26),
    "winter_m": _p(brows=0.66, oval=0.48, face_w=-0.28, chin_w=-0.24, chin_prom=0.36, cheek_vol=-0.22, nose_bridge_w=-0.26, nose_depth=0.34, nose_len=0.30, eye_fold=0.30, brow_tilt=0.18),

    # --- Ethnic diversity & cultural ---
    "hmong_f": _p(brows=0.60, round=0.56, face_w=0.32, cheek_bones=0.44, cheek_vol=0.40, eye_epi=0.42, eye_fold=-0.38, nose_bridge_w=0.18, nose_tip_up=0.24, nose_depth=-0.20, smile=0.18),
    "thai_f": _p(brows=0.56, oval=0.58, cheek_y=0.36, cheek_vol=0.20, chin_w=-0.36, chin_h=-0.18, eye_scale=0.32, eye_tilt=0.32, eye_fold=0.38, nose_tip_w=-0.20, lip_up=0.36, lip_lo=0.34, mouth_w=0.18),
    "dao_f": _p(brows=0.68, square=0.30, diamond=0.36, cheek_bones=0.56, chin_w=0.28, brow_tilt=-0.18, nose_nostril=0.32, eye_epi=0.30, laugh_lines=0.26),
    "ede_f": _p(brows=0.64, oval=0.44, cheek_bones=0.40, eye_fold=0.50, eye_scale=0.42, eye_open=0.30, nose_nostril=0.40, nose_tip_w=0.32, nose_depth=-0.22, lip_up=0.44, lip_lo=0.48, mouth_w=0.22),
    "vendor_ganh": _p(brows=0.58, round=0.48, fat=0.30, cheek_vol=0.46, cheek_y=-0.22, eye_bag=0.34, nose_mid_w=0.26, laugh_lines=0.44, smile=0.34),
    "artisan": _p(brows=0.72, beard=0.34, diamond=0.46, cheek_bones=0.50, chin_prom=0.28, nose_hump=0.26, nose_convex=0.28, eye_open=-0.22, brow_tilt=-0.22, laugh_lines=0.48),
    "monk": _p(brows=0.52, oval=0.42, round=0.28, cheek_vol=0.28, chin_w=0.20, chin_h=-0.16, brow_y=0.26, eye_open=-0.26, nose_depth=0.18, smile=0.22, lip_lo=0.20),
    "monk_khmer": _p(brows=0.68, square=0.38, jaw_bones=0.38, brow_y=-0.24, eye_fold=0.44, eye_scale=0.28, nose_bridge_w=0.36, nose_nostril=0.42, lip_up=0.40, lip_lo=0.42, mouth_w=0.26),
    "tay_f": _p(brows=0.54, oval=0.52, face_w=-0.28, cheek_y=0.26, cheek_vol=-0.20, chin_h=0.20, chin_w=-0.22, eye_epi=0.28, nose_bridge_w=-0.26, nose_depth=-0.14, mouth_w=-0.22, smile=0.18),
    "cham_f": _p(brows=0.66, diamond=0.50, cheek_bones=0.38, cheek_vol=-0.24, chin_w=-0.28, chin_h=0.26, eye_scale=0.46, eye_open=0.36, eye_fold=0.52, brow_tilt=0.32, nose_depth=0.32, nose_len=0.26, lip_up=0.30, lip_lo=0.30),
    "elder_f": _p(brows=0.36, aged=True, round=0.30, face_age=0.78, cheek_vol=-0.46, chin_h=-0.18, chin_prog=0.24, eye_bag=0.75, eye_open=-0.26, laugh_lines=0.75, mouth_h=-0.28, smile=0.28),

    # --- Students & transport ---
    "student_aodai": _p(brows=0.52, oval=0.50, face_age=-0.30, cheek_vol=0.34, chin_w=-0.36, chin_h=-0.24, eye_scale=0.42, nose_depth=-0.18, nose_tip_w=-0.26, smile=0.26),
    "school_boy": _p(brows=0.62, invtri=0.42, face_age=-0.34, fat=-0.26, cheek_vol=-0.24, chin_w=-0.32, chin_h=-0.20, eye_scale=0.38, eye_open=0.28, nose_len=-0.22, mouth_w=-0.18, smile=0.20),
    "xeom_driver": _p(brows=0.72, beard=0.28, square=0.52, jaw_bones=0.48, cheek_bones=0.42, chin_prom=0.26, eye_open=-0.28, eye_bag=0.26, nose_tip_w=0.32, mouth_w=0.28, smile=-0.20),
    "hmong_m": _p(brows=0.76, beard=0.06, round=0.32, face_w=0.38, cheek_bones=0.58, cheek_vol=0.28, nose_bridge_w=0.36, nose_nostril=0.34, eye_epi=0.40, eye_fold=-0.36, brow_y=-0.22),
    "dao_m": _p(brows=0.70, beard=0.26, diamond=0.52, fat=-0.40, cheek_vol=-0.36, cheek_bones=0.58, chin_prom=0.32, nose_convex=0.34, eye_bag=0.30, laugh_lines=0.42),
    "fisherman": _p(brows=0.76, beard=0.38, rect=0.50, face_age=0.35, fat=-0.30, jaw_bones=0.50, cheek_bones=0.46, eye_open=-0.34, eye_bag=0.46, brow_y=-0.28, laugh_lines=0.58, nose_nostril=0.32),
    "guard": _p(brows=0.74, beard=0.08, square=0.56, jaw_drop=0.36, chin_w=0.44, chin_h=0.24, brow_tilt=-0.34, brow_y=-0.24, eye_bag=0.36, laugh_lines=0.46, smile=-0.32),
    "porter": _p(brows=0.78, beard=0.18, square=0.66, face_w=0.28, jaw_bones=0.60, chin_w=0.48, chin_prom=0.32, nose_bridge_w=0.40, nose_nostril=0.38, mouth_w=0.26, smile=-0.18),

    # --- Safety & health/education ---
    "police": _p(brows=0.72, rect=0.44, jaw_bones=0.40, chin_w=0.28, chin_prom=0.30, chin_h=0.24, brow_tilt=-0.24, nose_len=0.26, eye_open=0.18, smile=-0.18),
    "doctor": _p(brows=0.64, oval=0.44, face_w=-0.20, cheek_vol=-0.26, chin_h=0.32, chin_w=-0.22, eye_bag=0.30, nose_depth=0.26, nose_bridge_w=-0.18, brow_tilt=0.16, laugh_lines=0.24),
    "csgt": _p(brows=0.76, rect=0.52, jaw_bones=0.52, chin_prom=0.40, chin_h=0.24, cheek_bones=0.44, fat=-0.28, brow_y=-0.26, brow_tilt=-0.30, eye_tilt=0.24, nose_depth=0.28, smile=-0.26),
    "firefighter": _p(brows=0.76, beard=0.10, square=0.58, chin_w=0.46, jaw_bones=0.50, chin_cleft=0.36, cheek_vol=0.24, nose_mid_w=0.32, nose_tip_w=0.26, brow_y=-0.26, mouth_w=0.24),
    "soldier": _p(brows=0.74, square=0.46, fat=-0.28, jaw_bones=0.44, cheek_vol=-0.26, chin_prom=0.22, chin_w=-0.18, cheek_bones=0.36, brow_tilt=-0.24, eye_open=-0.18, smile=-0.24),
    "militia": _p(brows=0.66, rect=0.36, fat=-0.28, jaw_bones=0.24, cheek_vol=-0.20, chin_w=-0.14, chin_h=0.40, nose_len=0.28, nose_depth=0.24, eye_space=0.24, eye_open=0.30, brow_y=0.24, mouth_w=-0.22),
    "nurse": _p(brows=0.54, invtri=0.52, jaw_bones=-0.28, chin_w=-0.52, chin_h=-0.30, chin_prog=-0.26, cheek_vol=0.40, cheek_bones=-0.24, cheek_y=0.24, eye_scale=0.46, eye_space=0.22, eye_open=0.30, nose_tip_w=-0.34, smile=0.38, lip_lo=0.24),
    "pharmacist": _p(brows=0.58, oval=0.58, face_w=-0.28, cheek_vol=-0.20, chin_h=0.32, chin_w=-0.24, nose_len=0.28, nose_depth=0.14, eye_scale=0.28, brow_tilt=0.26, smile=0.16),
    "teacher_f": _p(brows=0.58, oval=0.48, cheek_vol=0.16, cheek_bones=0.34, chin_h=0.22, eye_bag=0.28, laugh_lines=0.34, smile=0.36, brow_tilt=0.18, nose_len=0.18, lip_up=0.18, mouth_y=-0.18),
    "teacher_m": _p(brows=0.62, oval=0.34, rect=0.30, face_age=0.32, cheek_vol=-0.28, chin_h=0.28, nose_len=0.32, nose_depth=0.16, eye_bag=0.34, laugh_lines=0.40, brow_y=0.22),
    "univ_student": _p(brows=0.68, invtri=0.50, cheek_vol=0.28, cheek_bones=0.28, chin_w=-0.42, chin_prom=0.28, chin_h=-0.26, eye_scale=0.42, nose_depth=0.26, brow_tilt=0.20, smile=0.28, mouth_y=0.18),

    # --- Office & tech & transport ---
    "businessman": _p(brows=0.70, rect=0.48, jaw_bones=0.42, cheek_bones=0.38, chin_prom=0.34, nose_depth=0.30, nose_hump=0.22, laugh_lines=0.34, smile=-0.16),
    "engineer": _p(brows=0.68, beard=0.08, rect=0.40, jaw_bones=0.32, chin_w=0.34, chin_prom=0.24, cheek_bones=0.36, eye_open=-0.26, brow_tilt=-0.24, nose_depth=0.16, nose_len=0.20, laugh_lines=0.30, mouth_y=0.22),
    "tech_dev": _p(brows=0.60, invtri=0.48, fat=-0.40, face_w=-0.28, cheek_vol=-0.42, chin_w=-0.40, chin_h=-0.14, chin_prog=-0.26, eye_bag=0.44, eye_scale=0.28, nose_depth=0.14, mouth_w=-0.26, mouth_y=-0.20),
    "bank_staff": _p(brows=0.58, oval=0.50, invtri=0.24, cheek_bones=0.32, chin_w=-0.32, chin_prom=0.18, nose_bridge_w=-0.26, eye_tilt=0.26, lip_up=0.26, smile=0.22),
    "shipper": _p(brows=0.68, beard=0.12, diamond=0.36, fat=-0.38, cheek_bones=0.56, cheek_vol=-0.42, jaw_bones=0.26, chin_w=-0.24, chin_prom=0.38, nose_convex=0.28, nose_depth=0.16, eye_open=-0.24, mouth_y=0.18),
    "taxi_driver": _p(brows=0.64, beard=0.24, round=0.52, fat=0.32, cheek_vol=0.44, chin_w=0.34, nose_tip_w=0.30, eye_bag=0.26, laugh_lines=0.34, smile=0.24),
    "cyclo_driver": _p(brows=0.56, beard=0.36, aged=True, diamond=0.44, face_age=0.64, fat=-0.44, cheek_vol=-0.48, cheek_bones=0.56, eye_bag=0.68, eye_open=-0.32, laugh_lines=0.72, nose_convex=0.30),

    # --- Food service & trades ---
    "chef": _p(brows=0.68, beard=0.30, round=0.66, fat=0.58, cheek_vol=0.60, jaw_drop=0.40, chin_w=0.38, nose_nostril=0.30, smile=0.36, eye_open=-0.18),
    "barista_waiter": _p(brows=0.54, round=0.42, cheek_vol=0.54, cheek_y=0.26, chin_w=-0.38, chin_h=-0.38, eye_scale=0.44, nose_tip_up=0.36, nose_depth=-0.22, mouth_w=0.24, smile=0.42, lip_lo=0.28),
    "barber_salon": _p(brows=0.72, beard=0.14, invtri=0.44, jaw_bones=0.42, chin_prom=0.38, cheek_bones=0.48, fat=-0.32, nose_depth=0.34, brow_tilt=0.26, eye_tilt=0.26),
    "tour_guide": _p(brows=0.62, oval=0.46, cheek_bones=0.44, cheek_y=0.28, chin_prom=0.22, eye_scale=0.36, eye_tilt=0.30, smile=0.38, lip_up=0.26, nose_depth=0.14),
    "mechanic": _p(brows=0.78, beard=0.40, square=0.62, fat=0.46, cheek_vol=0.40, jaw_bones=0.56, jaw_drop=0.28, nose_bridge_w=0.38, nose_nostril=0.38, brow_y=-0.26, brow_tilt=-0.26),
    "electrician": _p(brows=0.70, beard=0.10, rect=0.38, square=0.24, jaw_bones=0.34, cheek_bones=0.34, fat=-0.26, chin_w=0.26, chin_h=0.28, nose_len=0.28, nose_mid_w=0.26, eye_space=0.24, brow_y=-0.20, mouth_y=0.18),
    "sanitation": _p(brows=0.64, round=0.36, square=0.22, cheek_bones=0.46, fat=0.20, jaw_bones=0.26, eye_bag=0.38, nose_nostril=0.28, laugh_lines=0.46, lip_up=-0.18),
    "factory_worker": _p(brows=0.58, round=0.40, oval=0.28, cheek_vol=0.34, chin_h=-0.18, nose_tip_up=0.20, nose_depth=-0.18, eye_epi=0.30, eye_fold=-0.26, smile=0.22),
    "artist_photographer": _p(brows=0.68, beard=0.44, oval=0.38, face_w=-0.24, fat=-0.30, cheek_bones=0.38, chin_h=0.28, eye_scale=0.30, brow_tilt=0.20, nose_convex=0.28),
    "athlete_jogger": _p(brows=0.64, diamond=0.42, cheek_bones=0.50, fat=-0.34, jaw_bones=0.32, chin_prom=0.28, eye_tilt=0.26, nose_depth=0.26, brow_tilt=-0.18, lip_lo=0.18),
}


def _smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def compute_face_mask(V: np.ndarray, B, head_top: float, dy: float) -> np.ndarray:
    """Compute per-vertex mask in [0, 1] restricting morphs to the anterior face.

    Strict invariants:
    - ``V[body, 1] >= head_top + dy - 0.065`` gets weight ``0.0`` so ``hat_fit``
      crown, forehead-Z, back-head-Z, and side-X clearances never change.
    - Back of skull / ears (``z <= 0.025``) and neck-torso seam (``head_w <= 0.55``)
      fade strictly to ``0.0``.
    - Eyeball vertices (``B.eye_obj[1]``) track full facial mask weight so
      eye translation targets move eyeballs in lockstep with their eyelids.
    """
    mask = np.zeros(len(V), dtype=np.float32)

    from humans import BI  # avoid import circularity when imported standalone

    w_head = B.W18[B.body, BI["head"]].astype(np.float32)
    w_seam = _smoothstep(0.55, 0.92, w_head)

    y_crown = float(head_top) + float(dy) - 0.065
    v_body = V[B.body]
    w_top = _smoothstep(y_crown - 0.002, y_crown - 0.020, v_body[:, 1])
    w_front = _smoothstep(0.025, 0.072, v_body[:, 2])

    mask[B.body] = (w_seam * w_top * w_front).astype(np.float32)

    ey_idx = np.asarray(B.eye_obj[1], dtype=np.int32)
    v_eye = V[ey_idx]
    mask[ey_idx] = (
        _smoothstep(y_crown - 0.002, y_crown - 0.020, v_eye[:, 1])
        * _smoothstep(0.025, 0.072, v_eye[:, 2])
    ).astype(np.float32)
    return mask


def apply_face_profile(
    V: np.ndarray,
    bid: str,
    cid: str,
    scale: float,
    head_top: float,
    dy: float,
    base=None,
) -> tuple[np.ndarray, dict[str, object]]:
    """Apply the 64-character 3D facial morph profile for ``cid`` onto fitted vertices ``V``.

    Returns ``(V_morphed, profile_dict)``. If ``cid`` is unknown, returns ``V`` unchanged.
    """
    prof = NPC_FACE_PROFILES.get(cid)
    if prof is None:
        return V, {"brows": 0.62, "beard": 0.0, "aged": False, "targets": {}}

    if base is None:
        import humans as HU
        base = HU.base()

    targets: dict[str, float] = prof["targets"]  # type: ignore[assignment]
    if not targets:
        return V, prof

    delta = np.zeros_like(V, dtype=np.float32)
    inv_scale = np.float32(1.0 / float(scale))
    for rel, weight in targets.items():
        if abs(weight) < 1e-4:
            continue
        delta += base.target(rel) * np.float32(weight) * inv_scale

    mask = compute_face_mask(V, base, head_top=head_top, dy=dy)[:, None]
    V_out = V + delta * mask

    # Guard nose-bridge forward Z below glasses bridge (chars.py asserts prop_glasses z >= 0.138)
    ey_idx = np.asarray(base.eye_obj[1], dtype=np.int32)
    bridge_band = (
        (V_out[base.body, 1] > float(V_out[ey_idx, 1].min()) - 0.008)
        & (V_out[base.body, 1] < float(V_out[ey_idx, 1].max()) + 0.008)
        & (np.abs(V_out[base.body, 0]) < 0.020)
        & (V_out[base.body, 2] > 0.115)
    )
    b_idx = base.body[bridge_band]
    if len(b_idx):
        cap_z = np.maximum(0.1355, V[b_idx, 2])
        V_out[b_idx, 2] = np.minimum(V_out[b_idx, 2], cap_z)

    return V_out, prof
