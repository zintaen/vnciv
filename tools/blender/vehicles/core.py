"""Core geometry, materials, wheel generator, articulated pivot builder, and GLB emitter
for the 100% PDF Vietnamese vehicle catalog (tools/blender/vehicles/).

Coordinate convention (Three.js world space, converted at mesh build inside Asset):
  +X = vehicle LEFT (LHD driver side, 2W kickstand side)
  +Y = UP (ground contact y = 0)
  +Z = FORWARD
"""
from __future__ import annotations

import math
import os
import sys
from math import atan2, cos, pi, radians, sin, sqrt

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

_HERE = os.path.dirname(os.path.abspath(__file__))
_BLENDER_DIR = os.path.dirname(_HERE)
if _BLENDER_DIR not in sys.path:
    sys.path.insert(0, _BLENDER_DIR)

from chars_glb import GLB  # noqa: E402
from vnkit_lib import (  # noqa: E402
    MAT,
    Asset,
    M,
    box,
    capsule,
    cone,
    cyl,
    hexc,
    hip,
    lathe,
    loft,
    prism,
    sphere,
    sweep,
    xf,
)

def list_q(q):
    return [float(q.x), float(q.y), float(q.z), float(q.w)]

# Register automotive/interior PBR materials (reuses vnkit_lib.Asset pipeline seamlessly)
MAT["paint"] = ("#ffffff", 0.24, 0.08)
MAT["tyre"] = ("#181a1f", 0.90, 0.0)
MAT["rubber"] = ("#181a1f", 0.90, 0.0)
MAT["rubber_trim"] = ("#1c1f24", 0.84, 0.0)
MAT["wheel_liner"] = ("#0c0e12", 0.95, 0.0)
MAT["grille_cavity"] = ("#0b0d11", 0.82, 0.04)
MAT["grille_gloss"] = ("#101216", 0.24, 0.16)
MAT["chrome"] = ("#e4e8ee", 0.14, 1.0)
MAT["chrome_dark"] = ("#555a62", 0.20, 0.96)
MAT["alu"] = ("#b9bdc2", 0.24, 0.94)
MAT["alloy_silver"] = ("#ced4dc", 0.20, 0.96)
MAT["steel"] = ("#8c9096", 0.36, 0.92)
MAT["steel_dark"] = ("#323740", 0.34, 0.88)
MAT["rotor_steel"] = ("#b4bac4", 0.26, 0.95)
MAT["mirror_glass"] = ("#dce4ee", 0.05, 1.0)
MAT["caliper_red"] = ("#c82424", 0.30, 0.60)
MAT["caliper_gold"] = ("#c89e36", 0.26, 0.92)
MAT["paint_clear"] = ("#ffffff", 0.22, 0.08)
MAT["vinyl"] = ("#1f2126", 0.52, 0.0)
MAT["leather_dark"] = ("#5c3a22", 0.58, 0.0)
MAT["stitch_tan"] = ("#b5865e", 0.62, 0.0)
MAT["stitch_dark"] = ("#3c3936", 0.64, 0.0)
MAT["cluster_bg"] = ("#122032", 0.16, 0.05)
MAT["drl_cyan"] = ("#38bdf8", 0.12, 0.0)
MAT["canvas_green"] = ("#265341", 0.86, 0.0)
MAT["canvas_cream"] = ("#ede7d5", 0.86, 0.0)
MAT["cushion_oxblood"] = ("#7a262c", 0.52, 0.0)
MAT["cushion_seam"] = ("#54181c", 0.58, 0.0)
MAT["crema_cream"] = ("#ebe5d6", 0.32, 0.0)
MAT["bus_ivory"] = ("#eef0f4", 0.28, 0.05)
MAT["reefer_white"] = ("#f4f5f7", 0.28, 0.06)
MAT["mixer_orange"] = ("#d46624", 0.34, 0.08)
MAT["vinbus_teal"] = ("#00a89c", 0.26, 0.12)
MAT["carmine_seat"] = ("#7a2c2c", 0.72, 0.0)
MAT["coach_blue_seat"] = ("#265a8c", 0.74, 0.0)
MAT["bunk_burgundy"] = ("#5b1e24", 0.76, 0.0)
# Calibrate legacy literal hex tokens across vehicle builders so every vertex has accurate _RM
for _hx in ("#030406", "#050608", "#060709", "#06070a", "#07080b", "#07090d", "#08090c", "#080a0e", "#090b0f", "#0a0c10", "#0b0d10", "#0b0d11", "#0b0d12", "#0b0e14", "#0c0e12", "#0c0e13", "#0c0f14", "#0e1014"):
    MAT.setdefault(_hx, (_hx, 0.86, 0.04))
for _hx in ("#101215", "#101216", "#111317", "#111318", "#12151a", "#14161a", "#14171c", "#14181e", "#141820", "#15161a", "#15171c", "#16181c", "#17191d", "#181b20", "#1b1e24", "#1c2026"):
    MAT.setdefault(_hx, (_hx, 0.30, 0.14))
for _hx in ("#0b1a2d", "#0c121b", "#0f2036", "#101824", "#10243d"):
    MAT.setdefault(_hx, (_hx, 0.14, 0.05))
for _hx in ("#38bdf8", "#7dd3fc", "#8cd4f5"):
    MAT.setdefault(_hx, (_hx, 0.12, 0.0))
for _hx in ("#d4dae2", "#d8dfe6", "#dce2ea", "#dcdfe4", "#e6e9ed", "#eef0f3", "#eef0f4", "#f2ece0", "#f2f0e8", "#f2f2ee", "#f4f5f7"):
    MAT.setdefault(_hx, (_hx, 0.28, 0.06))
for _hx in ("#2a78f0", "#2b4f78", "#2d4a6e", "#2f5e42", "#7c3f2c"):
    MAT.setdefault(_hx, (_hx, 0.68, 0.0))
MAT.setdefault("#dce4ee", ("#dce4ee", 0.05, 1.0))
MAT.setdefault("#c89e36", ("#c89e36", 0.26, 0.92))
MAT.setdefault("#181a1f", ("#181a1f", 0.90, 0.0))
MAT.setdefault("#22c55e", ("#22c55e", 0.12, 0.0))
MAT.setdefault("#f59e0b", ("#f59e0b", 0.12, 0.0))
for _hx in ("#e6dec8", "#e8e4da", "#efead8", "#f0efe8"):
    MAT.setdefault(_hx, (_hx, 0.34, 0.0))
MAT.setdefault("leather_tan", ("#7c5334", 0.56, 0.0))
MAT.setdefault("leather_cream", ("#d6cbb6", 0.54, 0.0))
MAT.setdefault("leather_black", ("#1e2024", 0.48, 0.0))
MAT.setdefault("carpet", ("#25272b", 0.94, 0.0))
MAT.setdefault("wood_trim", ("#6a3b22", 0.34, 0.0))
MAT.setdefault("led_drl", ("#f4f8ff", 0.08, 0.0))
MAT.setdefault("paint_trim", ("#ffffff", 0.34, 0.22))
MAT.setdefault("brass", ("#c99c38", 0.26, 1.0))
Asset.LAMP_MAT["led_drl"] = 1

_REPO_ROOT = os.path.abspath(os.path.join(_HERE, "..", "..", ".."))


def _has_6view_ref(vid):
    refs_dir = os.path.join(_REPO_ROOT, "data", "interim", "photoreal_3d", "refs_6view", "vehicle")
    for ext in (".webp", ".png", ".jpg", ".jpeg"):
        if os.path.isfile(os.path.join(refs_dir, f"{vid}{ext}")):
            return True
    return False

# Ergonomic rider constants kept compatible with tools/blender/chars.py & chars.js clips
KB = 1.18
BIKE0 = dict(seat=(0.0, 0.66, -0.15), foot_y=0.32, foot=(0.14, 0.3), grip=(0.25, 0.9, 0.16), lean=0.18)
BIKE = dict(
    seat=tuple(round(c * KB, 4) for c in BIKE0["seat"]),
    foot_y=round(BIKE0["foot_y"] * KB, 4),
    foot=tuple(round(c * KB, 4) for c in BIKE0["foot"]),
    grip=tuple(round(c * KB, 4) for c in BIKE0["grip"]),
    lean=BIKE0["lean"],
)
CAR = dict(seat_h=0.17, floor=0.05, foot=(0.13, 0.60), grip=(0.15, 0.36, 0.33), recline=-0.20, wheel_c=(0.0, 0.36, 0.33))
SEAT_HIP = 0.09
HEAD_TOP = 1.66
HIP = 0.85


def E(x=0.0, y=0.0, z=0.0):
    return Euler((x, y, z), "XYZ").to_quaternion()


def rsec(w, y0, y1, z, c=0.12):
    x = w * 0.5
    c = min(c, max(0.002, x * 0.9), max(0.002, (y1 - y0) * 0.45))
    return [
        (x, y0 + c, z),
        (x, y1 - c, z),
        (x - c, y1, z),
        (-x + c, y1, z),
        (-x, y1 - c, z),
        (-x, y0 + c, z),
        (-x + c, y0, z),
        (x - c, y0, z),
    ]


def rsec_xy(w, h, z=0.0, cy=0.0, c=0.04):
    return rsec(w, cy - h * 0.5, cy + h * 0.5, z, c=c)


def solid_loft(grid, thick=0.008):
    nu, nv = len(grid), len(grid[0])
    V0 = [Vector(p) for row in grid for p in row]
    N = [Vector((0, 0, 0)) for _ in V0]
    for i in range(nu - 1):
        for j in range(nv - 1):
            a, b, c, d = i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j + 1, i * nv + j + 1
            n = (V0[b] - V0[a]).cross(V0[c] - V0[a]) + (V0[c] - V0[a]).cross(V0[d] - V0[a])
            if n.length > 1e-10:
                n.normalize()
                for idx in (a, b, c, d):
                    N[idx] += n
    ht = thick * 0.5
    V = [tuple(p + (n.normalized() if n.length > 1e-8 else Vector((0, 1, 0))) * ht) for p, n in zip(V0, N)]
    V += [tuple(p - (n.normalized() if n.length > 1e-8 else Vector((0, 1, 0))) * ht) for p, n in zip(V0, N)]
    m = nu * nv
    F = []
    for i in range(nu - 1):
        for j in range(nv - 1):
            a, b, c, d = i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j + 1, i * nv + j + 1
            F.append((a, b, c, d))
            F.append((m + a, m + d, m + c, m + b))
    for i in range(nu - 1):
        F.append(((i + 1) * nv, i * nv, m + i * nv, m + (i + 1) * nv))
        F.append((i * nv + nv - 1, (i + 1) * nv + nv - 1, m + (i + 1) * nv + nv - 1, m + i * nv + nv - 1))
    for j in range(nv - 1):
        F.append((j, j + 1, m + j + 1, m + j))
        F.append(((nu - 1) * nv + j + 1, (nu - 1) * nv + j, m + (nu - 1) * nv + j, m + (nu - 1) * nv + j + 1))
    return V, F


def mirror_x_part(part):
    """Mirror (V, F) across X = 0 while reversing winding to preserve outward normals."""
    V, F = part
    return [(-v[0], v[1], v[2]) for v in V], [tuple(reversed(f)) for f in F]


def hs_bevel(part, off=0.008, seg=2, min_angle=32, profile=0.85):
    V, F = part
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in V]
    for f in F:
        bm.faces.new([vs[i] for i in f])
    bm.normal_update()
    lim = radians(min_angle)
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= lim]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=off, segments=max(2, seg), profile=profile, affect="EDGES", clamp_overlap=True)
    bm.verts.index_update()
    V2 = [tuple(v.co) for v in bm.verts]
    F2 = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V2, F2


def hs_subd(part, levels=1, support_w=0.010, min_angle=35, creases=None, mirror_x=False):
    V, F = part
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in V]
    for f in F:
        bm.faces.new([vs[i] for i in f])
    bm.normal_update()
    if support_w > 0:
        lim = radians(min_angle)
        edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= lim]
        if edges:
            bmesh.ops.bevel(bm, geom=edges, offset=support_w, segments=2, profile=1.0, affect="EDGES", clamp_overlap=True)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    me = bpy.data.meshes.new("_HS_SubD")
    bm.to_mesh(me)
    if creases is not None:
        cvals = [max(0.0, min(1.0, float(creases(e)))) for e in bm.edges]
        cr = me.attributes.new("crease_edge", "FLOAT", "EDGE")
        cr.data.foreach_set("value", cvals)
    bm.free()
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    ob = bpy.data.objects.new("_HS_SubD", me)
    bpy.context.scene.collection.objects.link(ob)
    try:
        if mirror_x:
            mir = ob.modifiers.new("Mirror", "MIRROR")
            mir.use_axis = (True, False, False)
            mir.use_clip = True
            mir.use_mirror_merge = True
            mir.merge_threshold = 0.001
        sub = ob.modifiers.new("SubD", "SUBSURF")
        sub.levels = levels
        sub.render_levels = levels
        sub.uv_smooth = "PRESERVE_CORNERS"
        dg = bpy.context.evaluated_depsgraph_get()
        me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=False, depsgraph=dg)
        V2 = [tuple(v.co) for v in me2.vertices]
        F2 = [tuple(p.vertices) for p in me2.polygons]
        bpy.data.meshes.remove(me2)
        return V2, F2
    finally:
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(me)


def _sculpted_spoke(p0, p1, w0, w1, thick, side_x):
    """Build a chamfered tapered 3D alloy spoke with beveled flanks between hub `p0` and rim `p1`."""
    dy, dz = p1[1] - p0[1], p1[2] - p0[2]
    ry, rz = -dz, dy
    ln = sqrt(ry * ry + rz * rz) or 1.0
    uy, uz = ry / ln, rz / ln
    sx = 1.0 if side_x >= 0 else -1.0
    x0_in = p0[0] - sx * thick * 0.55
    x0_out = p0[0] + sx * thick * 0.45
    x1_in = p1[0] - sx * thick * 0.45
    x1_out = p1[0] + sx * thick * 0.45
    # Slight ridge crest on the machined outer face for sharp specular highlights
    V = [
        (x0_out, p0[1] - uy * w0 * 0.84, p0[2] - uz * w0 * 0.84),
        (x0_out + sx * thick * 0.14, p0[1], p0[2]),
        (x0_out, p0[1] + uy * w0 * 0.84, p0[2] + uz * w0 * 0.84),
        (x1_out, p1[1] + uy * w1 * 0.84, p1[2] + uz * w1 * 0.84),
        (x1_out + sx * thick * 0.12, p1[1], p1[2]),
        (x1_out, p1[1] - uy * w1 * 0.84, p1[2] - uz * w1 * 0.84),
        (x0_in, p0[1] - uy * w0, p0[2] - uz * w0),
        (x0_in, p0[1] + uy * w0, p0[2] + uz * w0),
        (x1_in, p1[1] + uy * w1, p1[2] + uz * w1),
        (x1_in, p1[1] - uy * w1, p1[2] - uz * w1),
    ]
    F = [
        (0, 1, 4, 5), (1, 2, 3, 4),  # beveled machined outer face
        (9, 8, 7, 6),                # flat inner face
        (0, 5, 9, 6), (2, 7, 8, 3),  # tapered side walls
        (0, 6, 7, 1), (1, 7, 2),     # hub root cap
        (5, 4, 8, 9), (4, 3, 8),     # rim tip cap
    ]
    if sx > 0:
        F = [f[::-1] for f in F]
    return V, F


def _wedge_petal(r0, r1, a0, a1, x_in, x_out, seg=3):
    """Build a closed curved radial sector wedge between angles `a0..a1` and radii `r0..r1`."""
    x_lo, x_hi = (x_in, x_out) if x_in <= x_out else (x_out, x_in)
    V, F = [], []
    n = max(1, int(seg))
    for k in range(n + 1):
        a = a0 + (a1 - a0) * k / n
        ca, sa = cos(a), sin(a)
        V.extend([
            (x_lo, sa * r0, ca * r0), (x_lo, sa * r1, ca * r1),
            (x_hi, sa * r1, ca * r1), (x_hi, sa * r0, ca * r0),
        ])
    for k in range(n):
        b0, b1 = k * 4, (k + 1) * 4
        F.extend([
            (b0 + 0, b0 + 1, b1 + 1, b1 + 0),
            (b0 + 1, b0 + 2, b1 + 2, b1 + 1),
            (b0 + 2, b0 + 3, b1 + 3, b1 + 2),
            (b0 + 3, b0 + 0, b1 + 0, b1 + 3),
        ])
    F.extend([(0, 3, 2, 1), (n * 4 + 0, n * 4 + 1, n * 4 + 2, n * 4 + 3)])
    return V, F


def _revolve_ring_x(prof, seg=24):
    V, F = [], []
    m = len(prof)
    for k in range(seg):
        a = 2 * pi * k / seg
        sa, ca = sin(a), cos(a)
        for r_p, x_p in prof:
            V.append((x_p, sa * r_p, ca * r_p))
    for k in range(seg):
        k2 = (k + 1) % seg
        b0, b1 = k * m, k2 * m
        for i in range(m):
            i2 = (i + 1) % m
            F.append((b0 + i, b0 + i2, b1 + i2, b1 + i))
    return V, F


def _slotted_dish_wheel(A, r, ri, hw, sx, n_slots, dish_mat, lip_mat, seg=24, concave=False):
    """Build a stamped slotted commercial/classic steel dish wheel with open cooling holes over dark drum backing."""
    s = 1.0 if sx >= 0 else -1.0
    # Dark shadowed brake drum backing behind the slotted windows
    A.add(cyl(ri * 0.87, ri * 0.87, max(0.012, hw * 0.14), seg), "wheel_liner", M(s * hw * 0.28, 0, 0, 0, 0, pi / 2))
    if concave:
        # Rear dual outer wheel: rim flange sits outward, wheel face dishes deeply inward toward axle hub
        x_rim = s * hw * 0.72
        x_mid = s * hw * 0.44
        x_hub = s * hw * 0.24
    else:
        # Front / classic single wheel: rim step sits slightly inward, dish domes gently outward toward hub
        x_rim = s * hw * 0.50
        x_mid = s * hw * 0.56
        x_hub = s * hw * 0.62

    t_dish = max(0.012, hw * 0.10)
    r_outer_in = ri * 0.70
    r_outer_out = ri * 0.90
    r_hub_out = ri * 0.44
    r_hub_in = r * 0.17

    outer_prof = [
        (r_outer_in, x_mid - s * t_dish * 0.5),
        (r_outer_out, x_rim - s * t_dish * 0.5),
        (r_outer_out, x_rim + s * t_dish * 0.5),
        (r_outer_in, x_mid + s * t_dish * 0.5),
    ]
    inner_prof = [
        (r_hub_in, x_hub - s * t_dish * 0.5),
        (r_hub_out, x_mid - s * t_dish * 0.5),
        (r_hub_out, x_mid + s * t_dish * 0.5),
        (r_hub_in, x_hub + s * t_dish * 0.5),
    ]
    A.add(_revolve_ring_x(outer_prof, seg), lip_mat)
    A.add(_revolve_ring_x(inner_prof, seg if seg >= 24 else max(12, seg // 2)), dish_mat)

    # Radial stamped ribs bridging inner hub flange & outer rim ring -> real ventilation slots!
    half_bridge = (2 * pi * (0.5 * (r_hub_out + r_outer_in)) / n_slots) * 0.25
    for k in range(n_slots):
        a = 2 * pi * k / n_slots
        p0 = (x_mid, sin(a) * (r_hub_out - 0.005), cos(a) * (r_hub_out - 0.005))
        p1 = (x_mid, sin(a) * (r_outer_in + 0.005), cos(a) * (r_outer_in + 0.005))
        A.add(_sculpted_spoke(p0, p1, half_bridge * 0.90, half_bridge * 1.15, t_dish, s), dish_mat, flat=True)
    return x_hub


def _tread_lug_prism(w, c, t, skew=0.0):
    """8-vertex skewed shoulder tread block centered at local origin; Y=circumferential, Z=radial."""
    hw, hc, ht = w * 0.5, c * 0.5, t * 0.5
    V = [
        (-hw, -hc - skew, -ht), (hw, -hc + skew, -ht), (hw, hc + skew, -ht), (-hw, hc - skew, -ht),
        (-hw, -hc - skew, ht), (hw, -hc + skew, ht), (hw, hc + skew, ht), (-hw, hc - skew, ht),
    ]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return V, F


def _offroad_lug_prism(w, c, t, side_bias=0):
    """Sculpted off-road tread lug with smoothly chamfered outer shoulder edges and crisp lug depth.
    Local axes: X=lateral, Y=circumferential, Z=radial outward.
    """
    hw, hc, ht = w * 0.5, c * 0.5, t * 0.5
    # Tapered outer shoulder extensions (side_bias alternates subtle staggered side-biter reach)
    hw_l = hw * (1.03 if side_bias > 0 else 0.95)
    hw_r = hw * (1.03 if side_bias < 0 else 0.95)
    # 5 lateral cross-sections from -X shoulder -> crown -> +X shoulder
    xs = [
        (-hw_l, hc * 0.62, -ht * 0.20, -ht),
        (-hw * 0.78, hc * 0.80, ht * 0.68, -ht),
        (-hw * 0.56, hc * 0.92, ht, -ht),
        (hw * 0.56, hc * 0.92, ht, -ht),
        (hw * 0.78, hc * 0.80, ht * 0.68, -ht),
        (hw_r, hc * 0.62, -ht * 0.20, -ht),
    ]
    secs = []
    for px, cy, z_top, z_bot in xs:
        secs.append([
            (px, -cy, z_bot),
            (px, cy, z_bot),
            (px, cy * 0.82, z_top),
            (px, -cy * 0.82, z_top),
        ])
    return hs_bevel(loft(secs, caps=True), off=min(0.0036, t * 0.24), seg=2, min_angle=22, profile=0.72)


def _add_tire_shoulder_lugs(A, r, hw, w, style, side=0, concave=False):
    """Add crisp outer tire tread shoulder lugs strictly inside nominal radius `r` (preserves min_y = -r)."""
    if style in ("bicycle_road", "bicycle_city", "bicycle_mtb", "offroad") or r < 0.14:
        return
    is_narrow = w < 0.14
    n_lugs = 14 if is_narrow else (16 if style == "heavy" else 18)
    sxs = (1, -1) if (side == 0 and not concave) else ((side,) if side != 0 else (1,))
    if style == "heavy" and side == 0:
        # Inner tire of dual rear assembly: single outer-shoulder lug ring keeps poly budget lean
        sxs = (1, -1)
    lug_w = max(0.012, hw * (0.26 if is_narrow else 0.30))
    lug_t = max(0.004, min(0.010, r * (0.016 if is_narrow else 0.022)))
    lug_c = max(0.012, (2 * pi * r / n_lugs) * 0.44)
    skew = max(0.002, lug_c * 0.18)
    r_outer_cap = r * 0.994
    r_lug = sqrt(max(0.01, r_outer_cap * r_outer_cap - (lug_c * 0.5 + skew) ** 2)) - lug_t * 0.5 - 0.0002
    x_mag = hw * (0.62 if is_narrow else 0.72)
    for sx in sxs:
        phase = (pi / n_lugs) if sx < 0 else 0.0
        prism_geom = _tread_lug_prism(lug_w, lug_c, lug_t, skew=sx * skew)
        for k in range(n_lugs):
            a = phase + 2 * pi * k / n_lugs
            A.add(prism_geom, "tyre", M(sx * x_mag, sin(a) * r_lug, cos(a) * r_lug, -a, 0, 0), flat=True)


def _add_hub_fasteners_and_medallion(
    A,
    r,
    x_pocket,
    x_cap,
    sx,
    n_lug=5,
    lug_r=None,
    cap_r=None,
    nut_r=None,
    lip_col="alu",
    med_col="chrome_dark",
    stud_col="chrome",
    ring_seg=14,
):
    """Build stepped hub flange, recessed individual lug-nut cone seats, tapered hex nuts, and center-cap medallion."""
    lug_r = lug_r if lug_r is not None else r * 0.116
    cap_r = cap_r if cap_r is not None else r * 0.084
    nut_r = nut_r if nut_r is not None else r * 0.017
    s = 1.0 if sx >= 0 else -1.0

    # Stepped metallic hub flange ring + recessed lug-bolt pocket shoulder
    r_ch_in = max(cap_r * 0.94, lug_r - nut_r * 1.65)
    r_ch_out = lug_r + nut_r * 1.70
    r_lip_out = lug_r + nut_r * 2.32
    well_prof = [
        (r_ch_in, x_pocket - s * 0.006),
        (r_ch_out, x_pocket - s * 0.006),
        (r_ch_out, x_pocket + s * 0.001),
        (r_ch_in, x_pocket + s * 0.001),
    ]
    lip_prof = [
        (r_ch_out * 0.98, x_pocket - s * 0.002),
        (r_lip_out, x_pocket - s * 0.002),
        (r_lip_out - nut_r * 0.16, x_pocket + s * 0.0055),
        (r_ch_out * 0.98, x_pocket + s * 0.0055),
    ]
    A.add(_revolve_ring_x(well_prof, ring_seg), lip_col)
    A.add(_revolve_ring_x(lip_prof, ring_seg), lip_col)

    # Individual countersunk conical lug-nut seats inside the hub flange + tapered chrome hex lug nuts
    # Note: Rz(-s * pi / 2) maps local +Y -> +s * X (outward) and -Y -> -s * X (inward).
    cone_seat_prof = [
        (nut_r * 0.88, -0.005),
        (nut_r * 1.44, 0.004),
        (nut_r * 1.50, 0.004),
        (nut_r * 1.50, -0.005),
        (nut_r * 0.88, -0.005),
    ]
    bezel_prof = [
        (nut_r * 1.40, 0.001),
        (nut_r * 1.72, 0.001),
        (nut_r * 1.66, 0.0045),
        (nut_r * 1.42, 0.0045),
    ]
    cone_seat_mesh = lathe(cone_seat_prof, 10)
    bezel_mesh = lathe(bezel_prof, 10)
    phase = 0.0 if n_lug % 2 == 0 else 0.314
    for k in range(n_lug):
        la = phase + 2 * pi * k / n_lug
        ly, lz = sin(la) * lug_r, cos(la) * lug_r
        seat_m = M(x_pocket, ly, lz, 0, 0, -s * pi / 2)
        A.add(bezel_mesh, lip_col, seat_m)
        A.add(cone_seat_mesh, "wheel_liner", seat_m)
        A.add(cyl(nut_r * 0.84, nut_r * 1.02, 0.015, 6), "chrome", M(x_pocket + s * 0.003, ly, lz, 0, 0, -s * pi / 2))

    if cap_r > 0:
        # Multi-layer center-cap hub medallion (machined bezel + recessed medallion disc + raised emblem stud)
        A.add(cyl(cap_r, cap_r * 0.94, 0.014, ring_seg), "chrome", M(x_cap, 0, 0, 0, 0, pi / 2))
        A.add(cyl(cap_r * 0.78, cap_r * 0.78, 0.015, ring_seg), med_col, M(x_cap + s * 0.002, 0, 0, 0, 0, pi / 2))
        A.add(cyl(cap_r * 0.34, cap_r * 0.28, 0.017, 10), stud_col, M(x_cap + s * 0.004, 0, 0, 0, 0, pi / 2))
        A.add(box(0.005, cap_r * 0.14, cap_r * 0.56), stud_col, M(x_cap + s * 0.009, 0, 0), flat=True)


def _add_heavy_steer_hub_caps(
    A,
    r,
    ri,
    w,
    x_hub,
    sx,
    n_lug=10,
    hub_finish="chrome",
    ring_seg=16,
):
    """Build heavy truck & coach front steer hub: stepped protective lug-cover ring,
    deep domed/bullet wheel-nut protective caps, and a multi-step domed front axle cover."""
    s = 1.0 if sx >= 0 else -1.0
    sc_r = max(0.70, min(1.15, r / 0.48))
    t_dish = max(0.012, (w * 0.5) * 0.10)
    x_face = x_hub + s * t_dish * 0.5
    lug_r = ri * 0.41
    nut_r = r * 0.021
    cap_r = ri * 0.215

    is_chr = hub_finish == "chrome"
    ring_mat = "chrome_dark" if is_chr else "alu"
    cap_mat = "chrome" if is_chr else "steel_dark"
    accent_mat = "chrome_dark" if is_chr else "chrome_dark"

    # Base steer-axle bearing boss + multi-stepped domed front axle dust cover
    A.add(cyl(ri * 0.30, ri * 0.33, w * 0.18, 14), "steel_dark", M(x_hub + s * w * 0.04, 0, 0, 0, 0, s * pi / 2))
    dome_prof = [
        (0.0, -0.004),
        (cap_r * 1.08, -0.004),
        (cap_r * 1.08, 0.007 * sc_r),
        (cap_r * 0.96, 0.014 * sc_r),
        (cap_r * 0.90, 0.023 * sc_r),
        (cap_r * 0.72, 0.033 * sc_r),
        (cap_r * 0.40, 0.039 * sc_r),
        (0.0, 0.041 * sc_r),
    ]
    A.add(lathe(dome_prof, ring_seg), cap_mat, M(x_hub + s * w * 0.08, 0, 0, 0, 0, -s * pi / 2))
    A.add(cyl(cap_r * 0.46, cap_r * 0.40, 0.008 * sc_r, 12), accent_mat, M(x_hub + s * (w * 0.08 + 0.037 * sc_r), 0, 0, 0, 0, -s * pi / 2))
    A.add(box(0.005, cap_r * 0.14, cap_r * 0.56), cap_mat, M(x_hub + s * (w * 0.08 + 0.041 * sc_r), 0, 0), flat=True)

    # Stepped protective U-channel wheel-nut cover bezel encircling the lug circle
    r0 = max(ri * 0.335, lug_r - nut_r * 1.85)
    r1 = lug_r - nut_r * 1.42
    r2 = lug_r + nut_r * 1.42
    r3 = lug_r + nut_r * 2.38
    shroud_prof = [
        (r0, x_face - s * 0.004),
        (r3, x_face - s * 0.004),
        (r3, x_face + s * 0.019 * sc_r),
        (r3 - nut_r * 0.24, x_face + s * 0.025 * sc_r),
        (r2 + nut_r * 0.14, x_face + s * 0.025 * sc_r),
        (r2, x_face + s * 0.004),
        (r1, x_face + s * 0.004),
        (r1 - nut_r * 0.12, x_face + s * 0.016 * sc_r),
        (r0 + nut_r * 0.14, x_face + s * 0.016 * sc_r),
        (r0, x_face + s * 0.011 * sc_r),
    ]
    A.add(_revolve_ring_x(shroud_prof, ring_seg), ring_mat)

    # Deep bullet/domed protective wheel-nut caps seated cleanly inside the shroud track
    nut_cap_prof = [
        (0.0, -0.003),
        (nut_r * 1.28, -0.003),
        (nut_r * 1.28, 0.006 * sc_r),
        (nut_r * 1.16, 0.008 * sc_r),
        (nut_r * 1.14, 0.021 * sc_r),
        (nut_r * 0.96, 0.027 * sc_r),
        (nut_r * 0.62, 0.031 * sc_r),
        (0.0, 0.033 * sc_r),
    ]
    nut_cap_mesh = lathe(nut_cap_prof, 10)
    phase = 0.0 if n_lug % 2 == 0 else 0.314
    for k in range(n_lug):
        la = phase + 2 * pi * k / n_lug
        ly, lz = sin(la) * lug_r, cos(la) * lug_r
        A.add(nut_cap_mesh, cap_mat, M(x_face + s * 0.004, ly, lz, 0, 0, -s * pi / 2))


def _add_presta_valve(A, rim_r, tw_r, hw_r, va):
    """Build a sleek thin tall brass Presta valve stem + rim locknut collar centered inside the bicycle rim channel."""
    r_seat = rim_r - tw_r * 0.94
    r_stem = min(0.0022, hw_r * 0.30)
    r_lock = min(0.0040, hw_r * 0.54)
    stem_len = max(0.038, min(0.046, rim_r * 0.145))
    u_dir = Vector((0.0, -sin(va), -cos(va))).normalized()
    p_base = Vector((0.0, sin(va) * r_seat, cos(va) * r_seat))
    q = Vector((0.0, 1.0, 0.0)).rotation_difference(u_dir)
    rot_m = q.to_matrix().to_4x4()
    for frac, h_frac, rb, rt, seg_n, mat_k in (
        (0.03, 0.06, r_lock * 1.04, r_lock * 1.00, 8, "plastic_black"),
        (0.10, 0.11, r_lock, r_lock * 0.94, 6, "alu"),
        (0.47, 0.66, r_stem, r_stem * 0.96, 8, "brass"),
        (0.84, 0.16, r_stem * 0.64, r_stem * 0.64, 8, "brass"),
        (0.95, 0.09, r_stem * 0.80, r_stem * 0.72, 8, "chrome"),
    ):
        p = p_base + u_dir * (stem_len * frac)
        A.add(cyl(rt, rb, stem_len * h_frac, seg_n), mat_k, Matrix.Translation(p) @ rot_m)


def _add_schrader_valve(A, r, ri, x_seat, r_seat, sx, va, tilt_x=0.28, stem_len=None, r_base=None):
    """Build a crisp black-grommet / brass-shaft / black-cap Schrader valve stem inside the rim barrel."""
    s = 1.0 if sx >= 0 else -1.0
    stem_len = stem_len if stem_len is not None else max(0.022, min(0.044, r * 0.092))
    r_base = r_base if r_base is not None else max(0.0040, min(0.0072, r * 0.0150))
    u_dir = Vector((s * tilt_x, -sin(va), -cos(va))).normalized()
    p_base = Vector((x_seat, sin(va) * r_seat, cos(va) * r_seat))
    q = Vector((0.0, 1.0, 0.0)).rotation_difference(u_dir)
    rot_m = q.to_matrix().to_4x4()
    for frac, h_frac, rb, rt, mat_k in (
        (0.10, 0.28, r_base * 1.55, r_base * 1.32, "rubber"),
        (0.48, 0.54, r_base * 0.94, r_base * 0.94, "brass"),
        (0.84, 0.32, r_base * 1.24, r_base * 1.12, "plastic_black"),
    ):
        p = p_base + u_dir * (stem_len * frac)
        A.add(cyl(rt, rb, stem_len * h_frac, 8), mat_k, Matrix.Translation(p) @ rot_m)


def _recalc_outward_mesh(part):
    """Ensure closed manifold mesh faces point strictly outward."""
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


def _add_brembo_caliper(A, r, r_rot, hw, rotor_x, s_out, cal_a, caliper):
    """Build a curved multi-piston Brembo monobloc brake caliper straddling the rotor edge in the open spoke aperture."""
    is_perf = caliper in ("plastic_red", "gold_leaf")
    r_in = r_rot * (0.65 if is_perf else 0.70)
    r_out = r_rot * (1.052 if is_perf else 1.032)
    r_mid = 0.5 * (r_in + r_out)
    arc_half = 0.295 if is_perf else 0.220
    x_in = rotor_x - s_out * min(0.014, hw * 0.12)
    x_out = s_out * min(hw * 0.49, abs(rotor_x) + (0.040 if is_perf else 0.028))
    x_lo, x_hi = (x_in, x_out) if x_in <= x_out else (x_out, x_in)
    w_cal = x_hi - x_lo

    # Curved arched monobloc caliper body tapering cleanly at leading/trailing shoulders
    n_arc = 7
    secs = []
    for k in range(n_arc + 1):
        u = -1.0 + 2.0 * k / n_arc
        a = cal_a + u * arc_half
        sa, ca = sin(a), cos(a)
        taper = 1.0 - 0.16 * (u * u)
        r0 = r_mid - (r_mid - r_in) * taper
        r1 = r_mid + (r_out - r_mid) * taper
        x_a = x_lo + (w_cal * 0.08 * (u * u) if s_out < 0 else 0.0)
        x_b = x_hi - (w_cal * 0.08 * (u * u) if s_out > 0 else 0.0)
        dx_c = (x_b - x_a) * 0.14
        dr_c = min(0.005, (r1 - r0) * 0.16)
        ring = [
            (x_a, r0 + dr_c),
            (x_a, r1 - dr_c),
            (x_a + dx_c, r1),
            (x_b - dx_c, r1),
            (x_b, r1 - dr_c),
            (x_b, r0 + dr_c),
            (x_b - dx_c, r0),
            (x_a + dx_c, r0),
        ]
        secs.append([(px, sa * pr, ca * pr) for px, pr in ring])
    A.add(_recalc_outward_mesh(loft(secs, caps=True)), caliper)

    # Multi-piston cylinder domes protruding along the painted outer caliper housing
    n_pis = 3 if is_perf else 2
    pis_us = (-0.54, 0.0, 0.54) if is_perf else (-0.38, 0.38)
    pis_rad = max(0.010, r * (0.034 if is_perf else 0.028))
    r_pis = r_in + (r_out - r_in) * 0.45
    pis_h = 0.0075 if is_perf else 0.0055
    pis_mesh = cyl(pis_rad * 0.86, pis_rad * 1.02, pis_h, 10)
    for pu in pis_us:
        pa = cal_a + pu * arc_half
        A.add(pis_mesh, caliper, M(x_out + s_out * (pis_h * 0.32), sin(pa) * r_pis, cos(pa) * r_pis, 0, 0, -s_out * pi / 2))

    # Recessed outer radial bridge pad-inspection slot + chrome retaining pins (leaves outer painted face clear)
    br_arc = arc_half * (0.34 if is_perf else 0.30)
    br_r0 = r_out - (r_out - r_in) * 0.24
    br_r1 = r_out + 0.001
    br_x0 = x_out - s_out * w_cal * 0.38
    br_x1 = x_out - s_out * w_cal * 0.04
    bx_lo, bx_hi = (br_x0, br_x1) if br_x0 <= br_x1 else (br_x1, br_x0)
    br_secs = []
    for k in range(4):
        a = (cal_a - br_arc) + 2.0 * br_arc * k / 3.0
        sa, ca = sin(a), cos(a)
        br_secs.append([
            (bx_lo, sa * br_r0, ca * br_r0),
            (bx_lo, sa * br_r1, ca * br_r1),
            (bx_hi, sa * br_r1, ca * br_r1),
            (bx_hi, sa * br_r0, ca * br_r0),
        ])
    A.add(_recalc_outward_mesh(loft(br_secs, caps=True)), "wheel_liner", flat=True)
    if is_perf:
        # Twin chrome pad bridge pins + machined Brembo face badge bar + brass bleeder screw
        for pin_u in (-0.22, 0.22):
            pna = cal_a + pin_u * arc_half
            A.add(cyl(0.0030, 0.0030, w_cal * 0.44, 6), "chrome", M(x_out - s_out * w_cal * 0.16, sin(pna) * (r_out - 0.006), cos(pna) * (r_out - 0.006), 0, 0, pi / 2))
        r_badge = r_in + (r_out - r_in) * 0.72
        A.add(box(0.0035, r * 0.115, r * 0.016), "chrome", M(x_out + s_out * 0.0045, sin(cal_a) * r_badge, cos(cal_a) * r_badge, -cal_a, 0, 0), flat=True)
        ba = cal_a - arc_half * 0.78
        A.add(cyl(0.0042, 0.0036, 0.010, 6), "brass", M(x_out - s_out * w_cal * 0.24, sin(ba) * r_out, cos(ba) * r_out, pi / 2 - ba, 0, 0))


def _add_offroad_hub_and_locking_dial(A, r, hw, sx, sp_mat):
    """Build stepped offroad hub mounting deck, 6 beveled lug-nut washer collars + hex nuts,
    and a rugged 4x4 center locking hub barrel with fluted bezel & rotating selector dial."""
    s = 1.0 if sx >= 0 else -1.0
    x_back = hw * 0.44
    x_face = hw * 0.66
    # Stepped machined offroad hub deck (stays cleanly recessed behind x_face so washers & nuts pop)
    hub_prof = [
        (r * 0.072, s * x_back),
        (r * 0.198, s * x_back),
        (r * 0.198, s * (x_face - 0.005)),
        (r * 0.178, s * x_face),
        (r * 0.088, s * x_face),
        (r * 0.088, s * (x_face - 0.004)),
        (r * 0.072, s * (x_face - 0.004)),
    ]
    A.add(_recalc_outward_mesh(_revolve_ring_x(hub_prof, 18)), sp_mat)

    # 6 beveled lug-nut washer collars + deep-socket chrome hex acorn lug nuts between spokes
    lug_r = r * 0.136
    nut_r = r * 0.0175
    pocket_prof = [
        (0.0, -0.002),
        (nut_r * 2.15, -0.002),
        (nut_r * 2.15, 0.0018),
        (0.0, 0.0018),
    ]
    washer_prof = [
        (nut_r * 0.96, 0.001),
        (nut_r * 2.02, 0.001),
        (nut_r * 2.02, 0.0045),
        (nut_r * 1.46, 0.0090),
        (nut_r * 1.02, 0.0090),
        (nut_r * 0.96, 0.001),
    ]
    pocket_mesh = _recalc_outward_mesh(lathe(pocket_prof, 10))
    washer_mesh = _recalc_outward_mesh(lathe(washer_prof, 12))
    nut_mesh = _recalc_outward_mesh(lathe([
        (0.0, 0.008), (nut_r * 1.15, 0.008), (nut_r * 1.15, 0.021),
        (nut_r * 0.64, 0.0255), (0.0, 0.0255),
    ], 6))
    for k in range(6):
        la = pi / 6.0 + 2 * pi * k / 6
        ly, lz = sin(la) * lug_r, cos(la) * lug_r
        seat_m = M(s * x_face, ly, lz, 0, 0, -s * pi / 2)
        A.add(pocket_mesh, "wheel_liner", seat_m)
        A.add(washer_mesh, "alu", seat_m)
        A.add(nut_mesh, "chrome", seat_m)

    # Center 4x4 locking hub assembly: stepped anodized barrel, perimeter Allen bolts, knurled alu dial bezel, T-bar selector
    r_b0 = r * 0.090
    r_b1 = r * 0.080
    barrel_prof = [
        (0.0, -0.002),
        (r_b0, -0.002),
        (r_b0, 0.007),
        (r_b1, 0.010),
        (r_b1, 0.023),
        (r * 0.072, 0.027),
        (0.0, 0.027),
    ]
    bezel_prof = [
        (r * 0.058, 0.023),
        (r * 0.076, 0.023),
        (r * 0.074, 0.029),
        (r * 0.062, 0.0305),
        (r * 0.058, 0.027),
    ]
    hub_m = M(s * x_face, 0.0, 0.0, 0, 0, -s * pi / 2)
    A.add(_recalc_outward_mesh(lathe(barrel_prof, 18)), "steel_dark", hub_m)
    A.add(_recalc_outward_mesh(lathe(bezel_prof, 18)), "alu", hub_m)
    # Recessed dark dial pocket + 6 Allen flange bolts + 8 radial barrel knurl ribs
    A.add(cyl(r * 0.058, r * 0.058, 0.008, 16), "wheel_liner", M(s * (x_face + 0.024), 0, 0, 0, 0, pi / 2))
    for kb in range(6):
        ba = 2 * pi * kb / 6
        A.add(cyl(r * 0.006, r * 0.006, 0.009, 6), "alu", M(s * (x_face + 0.004), sin(ba) * r * 0.083, cos(ba) * r * 0.083, 0, 0, pi / 2))
    for kf in range(8):
        fa = 2 * pi * kf / 8
        A.add(box(0.011, r * 0.009, r * 0.009), "chrome_dark", M(s * (x_face + 0.016), sin(fa) * r_b1, cos(fa) * r_b1, -fa, 0, 0), flat=True)
    # Index lock markers (`sign_red` LOCK at 12 o'clock, `alu` FREE at 3 o'clock) + rotating T-bar locking selector dial
    A.add(box(0.005, r * 0.011, r * 0.006), "sign_red", M(s * (x_face + 0.029), r * 0.056, 0.0), flat=True)
    A.add(box(0.005, r * 0.006, r * 0.011), "alu", M(s * (x_face + 0.029), 0.0, r * 0.056), flat=True)
    A.add(cyl(r * 0.024, r * 0.022, 0.010, 12), "chrome_dark", M(s * (x_face + 0.028), 0, 0, 0, 0, pi / 2))
    A.add(hs_bevel(box(0.011, r * 0.106, r * 0.022), 0.0025, 2), "alu", M(s * (x_face + 0.031), 0, 0, 0.28, 0, 0))
    A.add(box(0.006, r * 0.034, r * 0.009), "sign_red", M(s * (x_face + 0.035), r * 0.032, r * 0.009, 0.28, 0, 0), flat=True)
    A.add(cyl(r * 0.008, r * 0.008, 0.012, 8), "chrome", M(s * (x_face + 0.032), 0, 0, 0, 0, pi / 2))


def wheel_styled(
    A,
    r,
    w,
    style="alloy5",
    rim="alu",
    spoke_c="alu",
    caliper="alu",
    ri_ratio=0.68,
    side=0,
    show_caliper=False,
    dual=False,
    whitewall=False,
    seg=24,
    concave=False,
    valve=True,
    steer=False,
    hub_finish="chrome",
):
    """Build a detailed wheel at local origin, axle along X, bottom at y = -r."""
    # Ensure ring segment count is divisible by 4 so a tire vertex always sits at exact bottom y = -r
    seg = max(16, ((int(seg) + 3) // 4) * 4)
    if style == "steel_cap" or whitewall:
        seg = max(seg, 28)
    elif style == "sport":
        seg = max(seg, 24)

    if dual:
        s_out = 1 if side == 0 else side
        for d_x, d_side, d_conc, d_valve in ((0.0, s_out, True, valve), (-s_out * w * 1.06, 0, False, False)):
            tw_sub = Asset("_sub", A.pack, ground=False, pbr=True)
            wheel_styled(
                tw_sub, r, w * 0.90, style="heavy", rim=rim, spoke_c=spoke_c,
                ri_ratio=ri_ratio, side=d_side, dual=False, seg=seg, concave=d_conc, valve=d_valve,
            )
            V_s, F_s = xf((tw_sub.V, tw_sub.F), M(d_x, 0, 0))
            o = len(A.V)
            A.V.extend(V_s); A.UV.extend([None] * len(V_s)); A.FL.extend([0.0] * len(V_s)); A.NN.extend([None] * len(V_s))
            for fi, f in enumerate(F_s):
                A.F.append(tuple(idx + o for idx in f))
                A.fc.append(tw_sub.fc[fi]); A.ft.append(tw_sub.ft[fi]); A.ff.append(tw_sub.ff[fi])
                A.fuv.append(None); A.fmat.append(None); A.flamp.append(0)
        A.add(cyl(r * 0.22, r * 0.22, w * 1.1, 14), "steel_dark", M(-s_out * w * 0.52, 0, 0, 0, 0, pi / 2))
        return

    if style in ("bicycle_road", "bicycle_city", "bicycle_mtb"):
        n = 28
        disc = style == "bicycle_mtb"
        nsp = 28 if style == "bicycle_city" else 32
        tire_r = r - w * 0.40
        rim_r = r - w * (0.95 if disc else 1.15)
        hw_t, tw_t = w * (0.52 if disc else 0.46), w * (0.48 if disc else 0.42)
        hw_r, tw_r = w * 0.40, w * 0.36
        # Rounded bicycle tire cross-section peaking at exact outer radius (tire_r + tw_t)
        secs_t = []
        for k in range(n):
            a = 2 * pi * k / n
            cy, cz = sin(a) * tire_r, cos(a) * tire_r
            ny, nz = sin(a), cos(a)
            secs_t.append([
                (-hw_t * 0.68, cy - ny * tw_t * 0.85, cz - nz * tw_t * 0.85),
                (hw_t * 0.68, cy - ny * tw_t * 0.85, cz - nz * tw_t * 0.85),
                (hw_t * 1.00, cy + ny * tw_t * 0.05, cz + nz * tw_t * 0.05),
                (hw_t * 0.86, cy + ny * tw_t * 0.66, cz + nz * tw_t * 0.66),
                (hw_t * 0.44, cy + ny * tw_t * 0.92, cz + nz * tw_t * 0.92),
                (0.0, cy + ny * tw_t, cz + nz * tw_t),
                (-hw_t * 0.44, cy + ny * tw_t * 0.92, cz + nz * tw_t * 0.92),
                (-hw_t * 0.86, cy + ny * tw_t * 0.66, cz + nz * tw_t * 0.66),
                (-hw_t * 1.00, cy + ny * tw_t * 0.05, cz + nz * tw_t * 0.05),
            ])
        # Stepped U-channel bicycle rim flange with recessed spoke bed and raised outer bead hooks
        secs_r = []
        for k in range(n):
            a = 2 * pi * k / n
            cy, cz = sin(a) * rim_r, cos(a) * rim_r
            ny, nz = sin(a), cos(a)
            secs_r.append([
                (-hw_r * 0.60, cy - ny * tw_r, cz - nz * tw_r),
                (hw_r * 0.60, cy - ny * tw_r, cz - nz * tw_r),
                (hw_r * 1.00, cy - ny * tw_r * 0.20, cz - nz * tw_r * 0.20),
                (hw_r * 1.00, cy + ny * tw_r * 1.02, cz + nz * tw_r * 1.02),
                (hw_r * 0.72, cy + ny * tw_r * 1.02, cz + nz * tw_r * 1.02),
                (hw_r * 0.56, cy + ny * tw_r * 0.35, cz + nz * tw_r * 0.35),
                (-hw_r * 0.56, cy + ny * tw_r * 0.35, cz + nz * tw_r * 0.35),
                (-hw_r * 0.72, cy + ny * tw_r * 1.02, cz + nz * tw_r * 1.02),
                (-hw_r * 1.00, cy + ny * tw_r * 1.02, cz + nz * tw_r * 1.02),
                (-hw_r * 1.00, cy - ny * tw_r * 0.20, cz - nz * tw_r * 0.20),
            ])
        for mat_key, secs in (("tyre", secs_t), ("chrome" if style == "bicycle_city" else rim, secs_r)):
            V, F = [], []
            m = len(secs[0])
            for s in secs:
                V.extend(s)
            for k in range(n):
                k2 = (k + 1) % n
                for i in range(m):
                    i2 = (i + 1) % m
                    F.append((k * m + i, k2 * m + i, k2 * m + i2, k * m + i2))
            A.add((V, F), mat_key)
        # Machined tapered hub flange collars + spoke-anchor sleeves where spokes meet hub shells
        hub_half_w = w * 0.5 + 0.022
        for sx in (1, -1):
            collar_prof = [
                (0.017, sx * 0.013),
                (0.021, sx * 0.016),
                (0.0325, sx * 0.019),
                (0.0335, sx * 0.0245),
                (0.025, sx * 0.0275),
                (0.0205, sx * 0.0285),
                (0.0205, sx * hub_half_w),
                (0.015, sx * hub_half_w),
                (0.015, sx * 0.013),
            ]
            A.add(_revolve_ring_x(collar_prof, 16), "chrome")
            A.add(cyl(0.010, 0.010, 0.014, 8), "steel", M(sx * (w * 0.5 + 0.028), 0, 0, 0, 0, pi / 2))
        A.add(cyl(0.019, 0.019, 0.032, 14), "alu", M(0, 0, 0, 0, 0, pi / 2))
        for k in range(nsp):
            a = 2 * pi * k / nsp
            sx = 1 if k % 2 == 0 else -1
            tang = a + (0.28 if (k // 2) % 2 == 0 else -0.28)
            p0 = (sx * 0.022, sin(a) * 0.0285, cos(a) * 0.0285)
            p1 = (0.0, sin(tang) * rim_r, cos(tang) * rim_r)
            A.add(sweep([p0, p1], 0.0020, 4), "chrome")
            # Tiny brass/alu spoke nipple collar at rim channel entry
            u_rim = Vector((p0[0] - p1[0], p0[1] - p1[1], p0[2] - p1[2])).normalized()
            q_nip = Vector((0.0, 1.0, 0.0)).rotation_difference(u_rim)
            p_nip = Vector(p1) + u_rim * 0.006
            A.add(cyl(0.0028, 0.0022, 0.010, 6), "brass", Matrix.Translation(p_nip) @ q_nip.to_matrix().to_4x4())
        if valve:
            va_bike = -2.805 if style == "bicycle_city" else -2.454
            _add_presta_valve(A, rim_r, tw_r, hw_r, va_bike)
        return

    # Automobile / Motorcycle / Heavy tire ring
    ri = r * (
        0.72 if style == "wire"
        else 0.74 if style == "sport"
        else 0.62 if style == "heavy"
        else 0.64 if (style == "steel_cap" and r >= 0.24)
        else 0.66 if style == "offroad"
        else ri_ratio
    )
    hw = w * 0.5
    r_tire = r - 0.006 if style == "offroad" else r
    if w >= 0.14 and style != "offroad":
        # Smooth rounded convex radial sidewall bulge, bead molding rib & 3 crisp circumferential water-drainage grooves
        g_d = max(0.0052, min(0.0090, r_tire * 0.020))
        r_gr = r_tire - g_d
        prof = [
            (ri * 0.975, -hw * 0.76),
            (ri * 1.012, -hw * 0.855),
            (ri * 1.040, -hw * 0.916),
            (ri * 1.055, -hw * 0.896),
            (ri + (r_tire - ri) * 0.30, -hw * 0.97),
            (ri + (r_tire - ri) * 0.62, -hw * 1.015),
            (r_tire * 0.935, -hw * 0.992),
            (r_tire * 0.968, -hw * 0.91),
            (r_tire * 0.982, -hw * 0.76),
            (r_tire * 0.990, -hw * 0.56),
            (r_tire, -hw * 0.48),
            (r_tire, -hw * 0.324),
            (r_gr, -hw * 0.308),
            (r_gr, -hw * 0.252),
            (r_tire, -hw * 0.236),
            (r_tire, -hw * 0.044),
            (r_gr, -hw * 0.028),
            (r_gr, hw * 0.028),
            (r_tire, hw * 0.044),
            (r_tire, hw * 0.236),
            (r_gr, hw * 0.252),
            (r_gr, hw * 0.308),
            (r_tire, hw * 0.324),
            (r_tire, hw * 0.48),
            (r_tire * 0.990, hw * 0.56),
            (r_tire * 0.982, hw * 0.76),
            (r_tire * 0.968, hw * 0.91),
            (r_tire * 0.935, hw * 0.992),
            (ri + (r_tire - ri) * 0.62, hw * 1.015),
            (ri + (r_tire - ri) * 0.30, hw * 0.97),
            (ri * 1.055, hw * 0.896),
            (ri * 1.040, hw * 0.916),
            (ri * 1.012, hw * 0.855),
            (ri * 0.975, hw * 0.76),
        ]
    elif style == "offroad":
        prof = [
            (ri * 0.975, -hw * 0.76),
            (ri * 1.012, -hw * 0.855),
            (ri * 1.040, -hw * 0.918),
            (ri * 1.055, -hw * 0.898),
            (ri + (r_tire - ri) * 0.34, -hw * 0.98),
            (ri + (r_tire - ri) * 0.66, -hw * 1.02),
            (r_tire * 0.945, -hw * 0.99),
            (r_tire * 0.980, -hw * 0.86),
            (r_tire * 0.990, -hw * 0.54),
            (r_tire, -hw * 0.36),
            (r_tire * 0.984, -hw * 0.20),
            (r_tire, -hw * 0.09),
            (r_tire, hw * 0.09),
            (r_tire * 0.984, hw * 0.20),
            (r_tire, hw * 0.36),
            (r_tire * 0.990, hw * 0.54),
            (r_tire * 0.980, hw * 0.86),
            (r_tire * 0.945, hw * 0.99),
            (ri + (r_tire - ri) * 0.66, hw * 1.02),
            (ri + (r_tire - ri) * 0.34, hw * 0.98),
            (ri * 1.055, hw * 0.898),
            (ri * 1.040, hw * 0.918),
            (ri * 1.012, hw * 0.855),
            (ri * 0.975, hw * 0.76),
        ]
    else:
        # Rounded motorcycle/scooter/trike sidewall, subtle bead molding rib & parabolic domed tread crown
        prof = [
            (ri * 0.980, -hw * 0.72),
            (ri * 1.012, -hw * 0.835),
            (ri * 1.038, -hw * 0.890),
            (ri * 1.052, -hw * 0.870),
            (ri + (r_tire - ri) * 0.30, -hw * 0.945),
            (ri + (r_tire - ri) * 0.62, -hw * 1.005),
            (r_tire * 0.940, -hw * 0.96),
            (r_tire * 0.972, -hw * 0.78),
            (r_tire * 0.988, -hw * 0.52),
            (r_tire * 0.996, -hw * 0.26),
            (r_tire, 0.0),
            (r_tire * 0.996, hw * 0.26),
            (r_tire * 0.988, hw * 0.52),
            (r_tire * 0.972, hw * 0.78),
            (r_tire * 0.940, hw * 0.96),
            (ri + (r_tire - ri) * 0.62, hw * 1.005),
            (ri + (r_tire - ri) * 0.30, hw * 0.945),
            (ri * 1.052, hw * 0.870),
            (ri * 1.038, hw * 0.890),
            (ri * 1.012, hw * 0.835),
            (ri * 0.980, hw * 0.72),
        ]
    A.add(_revolve_ring_x(prof, seg), "tyre")
    _add_tire_shoulder_lugs(A, r, hw, w, style, side=side, concave=concave)
    if style == "offroad":
        # Sculpted chamfered off-road tread & shoulder lugs landing cleanly at exact outer radius r (y0 == 0.0000)
        lug_t, lug_c = 0.014, 0.036
        r_lug = r - lug_t * 0.5
        lug_even = _offroad_lug_prism(w * 0.84, lug_c, lug_t, side_bias=1)
        lug_odd = _offroad_lug_prism(w * 0.84, lug_c, lug_t, side_bias=-1)
        for k in range(20):
            a = 2 * pi * k / 20
            A.add(lug_even if k % 2 == 0 else lug_odd, "tyre", M(0, sin(a) * r_lug, cos(a) * r_lug, -a, 0, 0))
    if whitewall:
        s_out = 1 if side == 0 else side
        r_ww0 = ri * 1.055
        r_ww1 = ri + (r_tire - ri) * 0.18
        r_ww2 = ri + (r_tire - ri) * 0.32
        r_ww3 = ri + (r_tire - ri) * 0.44
        ww = [
            (r_ww0, s_out * hw * 0.880),
            (r_ww0, s_out * hw * 0.916),
            (r_ww1, s_out * hw * 0.964),
            (r_ww2, s_out * hw * 0.995),
            (r_ww3, s_out * hw * 1.008),
            (r_ww3 * 0.992, s_out * hw * 0.972),
        ]
        A.add(_revolve_ring_x(ww, seg), "leather_cream")

    rim_mat = "chrome" if style in ("wire", "steel_cap") else "chrome_dark" if style == "offroad" else rim
    s_out = 1 if side == 0 else side
    sxs = (1, -1) if side == 0 else (side,)

    if style == "wire":
        rprof = [
            (ri * 0.90, -hw * 0.74), (ri * 0.96, -hw * 0.78), (ri * 1.028, -hw * 0.82), (ri * 1.032, -hw * 0.87),
            (ri * 0.975, -hw * 0.85), (ri * 0.91, -hw * 0.62), (ri * 0.86, 0.0), (ri * 0.91, hw * 0.62),
            (ri * 0.975, hw * 0.85), (ri * 1.032, hw * 0.87), (ri * 1.028, hw * 0.82), (ri * 0.96, hw * 0.78),
            (ri * 0.90, hw * 0.74),
        ]
        A.add(_revolve_ring_x(rprof, seg), "chrome")
        A.add(cyl(r * 0.15, r * 0.15, w * 0.80, 14), "alu", M(0, 0, 0, 0, 0, pi / 2))
        for sx in (1, -1):
            # Machined stepped flange collar where wire spokes anchor to hub shell
            fl_prof = [
                (r * 0.148, sx * hw * 0.38),
                (r * 0.188, sx * hw * 0.47),
                (r * 0.218, sx * hw * 0.51),
                (r * 0.218, sx * hw * 0.61),
                (r * 0.182, sx * hw * 0.65),
                (r * 0.150, sx * hw * 0.68),
                (r * 0.145, sx * hw * 0.38),
            ]
            A.add(_revolve_ring_x(fl_prof, 16), "chrome")
        A.add(cyl(r * 0.34, r * 0.34, 0.008, 16), "steel", M(hw * 0.62, 0, 0, 0, 0, pi / 2))
        if show_caliper:
            A.add(box(0.036, r * 0.22, r * 0.13), caliper, M(hw * 0.66, r * 0.30, r * 0.15), bev=0.005)
        nsp = 24
        for k in range(nsp):
            a = 2 * pi * k / nsp
            sx = 1 if k % 2 == 0 else -1
            tang = a + (0.28 if (k // 2) % 2 == 0 else -0.28)
            p0 = (sx * hw * 0.56, sin(a) * r * 0.194, cos(a) * r * 0.194)
            p1 = (0.0, sin(tang) * ri * 0.90, cos(tang) * ri * 0.90)
            A.add(sweep([p0, p1], 0.0023, 4), "chrome")
            u_sp = Vector((p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])).normalized()
            q_sp = Vector((0.0, 1.0, 0.0)).rotation_difference(u_sp)
            # Spoke-root collar at hub flange & brass spoke nipple sleeve at rim bed
            A.add(cyl(0.0036, 0.0032, 0.008, 6), "alu", Matrix.Translation(Vector(p0) + u_sp * 0.004) @ q_sp.to_matrix().to_4x4())
            A.add(cyl(0.0032, 0.0038, 0.012, 6), "brass", Matrix.Translation(Vector(p1) - u_sp * 0.006) @ q_sp.to_matrix().to_4x4())
        if valve:
            _add_schrader_valve(A, r, ri, 0.0, ri * 0.86, s_out, -1.95, tilt_x=0.24)
        return

    if style == "steel_cap":
        # Pressed slotted steel dish wheel + stepped outer bead flange + smooth convex chrome dog-dish hubcap
        rprof = [
            (ri * 0.88, -hw * 0.72), (ri * 0.96, -hw * 0.78), (ri * 1.028, -hw * 0.82), (ri * 1.032, -hw * 0.87),
            (ri * 0.975, -hw * 0.85), (ri * 0.88, -hw * 0.56), (ri * 0.88, hw * 0.56), (ri * 0.975, hw * 0.85),
            (ri * 1.032, hw * 0.87), (ri * 1.028, hw * 0.82), (ri * 0.96, hw * 0.78), (ri * 0.88, hw * 0.72),
        ]
        dish = "alu" if r < 0.24 else "steel_dark"  # small scooter rims are bare silver steel
        A.add(_revolve_ring_x(rprof, seg), dish)
        n_sl = 12 if r >= 0.24 else 8
        cap_prof = [
            (0.0, 0.036),
            (ri * 0.14, 0.035),
            (ri * 0.26, 0.031),
            (ri * 0.36, 0.025),
            (ri * 0.43, 0.017),
            (ri * 0.47, 0.008),
            (ri * 0.475, 0.0),
            (ri * 0.44, -0.002),
            (0.0, -0.002),
        ]
        cap_mesh = lathe(cap_prof, seg)
        for sx in sxs:
            x_hub = _slotted_dish_wheel(A, r, ri, hw, sx, n_sl, dish, dish, seg=seg, concave=False)
            A.add(cap_mesh, "chrome", M(x_hub + sx * 0.004, 0, 0, 0, 0, -sx * pi / 2))
            med_col = "paint" if whitewall else "steel_dark"
            A.add(cyl(ri * 0.23, ri * 0.28, 0.012, seg), med_col, M(x_hub + sx * 0.031, 0, 0, 0, 0, sx * pi / 2), tint=1 if whitewall else 0)
            A.add(cyl(ri * 0.11, ri * 0.09, 0.012, max(16, seg)), "chrome", M(x_hub + sx * 0.038, 0, 0, 0, 0, pi / 2))
            if r >= 0.24:
                _add_hub_fasteners_and_medallion(
                    A, r, x_hub + sx * 0.008, x_hub + sx * 0.032, sx,
                    n_lug=5, lug_r=ri * 0.54, cap_r=0.0, nut_r=r * 0.016,
                    lip_col="steel", med_col=med_col, stud_col="chrome", ring_seg=seg,
                )
            if valve and (side != 0 or sx > 0):
                _add_schrader_valve(A, r, ri, sx * hw * 0.60, ri * 0.88, sx, -0.393, tilt_x=0.35)
        return

    if style == "heavy":
        # Commercial heavy truck / city bus slotted dish wheel + stepped outer bead flange + Schrader valve
        rprof = [
            (ri * 0.87, -hw * 0.72), (ri * 0.945, -hw * 0.77), (ri * 0.975, -hw * 0.83),
            (ri * 1.028, -hw * 0.84), (ri * 1.032, -hw * 0.89), (ri * 0.975, -hw * 0.86),
            (ri * 0.88, -hw * 0.62), (ri * 0.88, hw * 0.62), (ri * 0.975, hw * 0.86),
            (ri * 1.032, hw * 0.89), (ri * 1.028, hw * 0.84), (ri * 0.975, hw * 0.83),
            (ri * 0.945, hw * 0.77), (ri * 0.87, hw * 0.72),
        ]
        A.add(_revolve_ring_x(rprof, seg), rim)
        n_hlug = 10 if r >= 0.45 else 8
        for sx in sxs:
            x_hub = _slotted_dish_wheel(A, r, ri, hw, sx, 8, rim, rim, seg=seg, concave=concave)
            # Visible ventilated brake rotor / drum backing ring recessed behind heavy wheel slots
            A.add(cyl(ri * 0.78, ri * 0.78, 0.016, max(16, seg)), "rotor_steel", M(sx * hw * 0.14, 0, 0, 0, 0, pi / 2))
            A.add(box(0.034, ri * 0.34, ri * 0.18), "steel_dark", M(sx * hw * 0.18, ri * 0.56, ri * 0.30, -0.5), bev=0.004)
            if steer and not concave:
                _add_heavy_steer_hub_caps(
                    A, r, ri, w, x_hub, sx, n_lug=n_hlug, hub_finish=hub_finish, ring_seg=max(14, seg // 2 + 4),
                )
            else:
                hub_off = sx * (w * 0.15 if concave else w * 0.07)
                A.add(cyl(ri * 0.30, ri * 0.34, w * 0.20, 14), "steel_dark", M(x_hub + hub_off * 0.5, 0, 0, 0, 0, sx * pi / 2))
                A.add(cyl(ri * 0.18, ri * 0.19, w * (0.30 if concave else 0.21), 12), "steel", M(x_hub + hub_off, 0, 0, 0, 0, pi / 2))
                _add_hub_fasteners_and_medallion(
                    A, r, x_hub + sx * 0.013, x_hub + hub_off + sx * w * (0.14 if concave else 0.10), sx,
                    n_lug=n_hlug, lug_r=ri * 0.41, cap_r=ri * 0.21, nut_r=r * 0.021,
                    lip_col=rim, med_col="steel_dark", stud_col="chrome", ring_seg=14,
                )
            if valve and (side != 0 or sx > 0):
                vx = sx * hw * 0.64
                vr = ri * (0.82 if concave else 0.90)
                _add_schrader_valve(A, r, ri, vx, vr, sx, -0.393, tilt_x=0.58 if concave else 0.36)
        return

    # Two-tone rim barrel: stepped machined outer bead lip/flange + deep dark recessed inner wheel barrel
    if side != 0:
        lip_prof = [
            (ri * 0.87, s_out * hw * 0.56),
            (ri * 0.915, s_out * hw * 0.68),
            (ri * 0.955, s_out * hw * 0.74),
            (ri * 0.985, s_out * hw * 0.81),
            (ri * 1.028, s_out * hw * 0.82),
            (ri * 1.032, s_out * hw * 0.875),
            (ri * 0.980, s_out * hw * 0.865),
            (ri * 0.90, s_out * hw * 0.66),
            (ri * 0.87, s_out * hw * 0.58),
        ]
        dark_prof = [
            (ri * 0.88, -s_out * hw * 0.74),
            (ri * 1.028, -s_out * hw * 0.85),
            (ri * 1.028, -s_out * hw * 0.72),
            (ri * 0.88, -s_out * hw * 0.58),
            (ri * 0.83, -s_out * hw * 0.10),
            (ri * 0.86, s_out * hw * 0.56),
            (ri * 0.89, s_out * hw * 0.56),
            (ri * 0.86, -s_out * hw * 0.10),
        ]
        A.add(_revolve_ring_x(lip_prof, seg), rim_mat)
        A.add(_revolve_ring_x(dark_prof, seg), "wheel_liner")
        # Closed dark backing shadow plate inside barrel so brake rotor & caliper pop sharply
        A.add(cyl(ri * 0.84, ri * 0.84, 0.012, seg), "wheel_liner", M(-s_out * hw * 0.22, 0, 0, 0, 0, pi / 2))
    else:
        rprof = [
            (ri * 0.90, -hw * 0.72), (ri * 0.96, -hw * 0.78), (ri * 1.028, -hw * 0.82), (ri * 1.032, -hw * 0.875),
            (ri * 0.980, -hw * 0.865), (ri * 0.91, -hw * 0.62), (ri * 0.86, 0.0), (ri * 0.91, hw * 0.62),
            (ri * 0.980, hw * 0.865), (ri * 1.032, hw * 0.875), (ri * 1.028, hw * 0.82), (ri * 0.96, hw * 0.78),
            (ri * 0.90, hw * 0.72),
        ]
        A.add(_revolve_ring_x(rprof, seg), rim_mat)

    # Subtle recessed cross-drilled / slotted brake rotor & colored caliper inside wheel barrel (for 4W/car wheels)
    if side != 0 and r >= 0.20:
        rotor_x = s_out * hw * 0.14
        is_sport_rotor = style == "sport" or caliper in ("plastic_red", "gold_leaf")
        r_rot = min(ri * 0.78, r * (0.55 if is_sport_rotor else 0.46))
        if is_sport_rotor:
            # Two-plate cross-vented steel rotor + dark internal cooling vane spacer + anodized hat + bobbin pins
            A.add(cyl(r_rot, r_rot, 0.005, max(24, seg)), "rotor_steel", M(rotor_x - s_out * 0.0045, 0, 0, 0, 0, pi / 2))
            A.add(cyl(r_rot, r_rot, 0.005, max(24, seg)), "rotor_steel", M(rotor_x + s_out * 0.0045, 0, 0, 0, 0, pi / 2))
            A.add(cyl(r_rot * 0.985, r_rot * 0.985, 0.005, max(24, seg)), "steel_dark", M(rotor_x, 0, 0, 0, 0, pi / 2))
            A.add(cyl(r_rot * 0.45, r_rot * 0.50, 0.024, 18), "steel_dark", M(rotor_x + s_out * 0.008, 0, 0, 0, 0, pi / 2))
            for kb in range(10):
                ba = 2 * pi * kb / 10
                A.add(cyl(r_rot * 0.020, r_rot * 0.020, 0.016, 6), "chrome", M(rotor_x + s_out * 0.009, sin(ba) * r_rot * 0.475, cos(ba) * r_rot * 0.475, 0, 0, pi / 2))
            # 12 spiral radial arcs x 3 cross-drilled cooling holes cleanly penetrating both rotor friction plates
            r_hole = max(0.0038, r_rot * 0.026)
            hole_mesh = cyl(r_hole, r_hole, 0.0175, 8)
            for k in range(12):
                a_base = 2 * pi * k / 12
                for r_frac, da in ((0.60, 0.00), (0.74, 0.09), (0.88, 0.18)):
                    ha = a_base + da
                    A.add(hole_mesh, "wheel_liner", M(rotor_x, sin(ha) * r_rot * r_frac, cos(ha) * r_rot * r_frac, 0, 0, pi / 2))
        else:
            A.add(cyl(r_rot, r_rot, 0.014, max(18, seg)), "rotor_steel", M(rotor_x, 0, 0, 0, 0, pi / 2))
            A.add(cyl(r_rot * 0.46, r_rot * 0.52, 0.024, 14), "steel_dark", M(rotor_x + s_out * 0.008, 0, 0, 0, 0, pi / 2))
            # Machined diagonal cooling slots across rotor friction band
            for k in range(8):
                sa = 2 * pi * k / 8
                mr = r_rot * 0.74
                A.add(
                    box(0.006, r_rot * 0.34, 0.009),
                    "wheel_liner",
                    M(rotor_x + s_out * 0.006, sin(sa) * mr, cos(sa) * mr, -(sa + 0.36), 0, 0),
                    flat=True,
                )
        # Painted multi-piston Brembo brake caliper cleanly nested in the visible 2-4 o'clock spoke aperture
        cal_a_map = {
            "sport": 3.09,
            "alloy5": 3.09,
            "alloy5twin": 3.09,
            "alloy6": 2.618,
            "alloy10": 2.827,
            "aero": 3.58,
            "ev_aero": 3.58,
        }
        _add_brembo_caliper(A, r, r_rot, hw, rotor_x, s_out, cal_a_map.get(style, 3.09), caliper)
    elif show_caliper and r >= 0.22:
        A.add(cyl(r * 0.40, r * 0.40, 0.008, 16), "steel", M(0, 0, 0, 0, 0, pi / 2))

    # Style-dispatched wheel faces
    sp_mat = "chrome_dark" if style == "offroad" else spoke_c
    med_col = "grille_gloss" if caliper in ("plastic_red", "gold_leaf") else ("grille_gloss" if style == "aero" else "chrome_dark")
    stud_col = "gold_leaf" if caliper == "gold_leaf" else ("plastic_red" if caliper == "plastic_red" else "chrome")
    for sx in sxs:
        hx = sx * hw * (0.48 if side == 0 else 0.56)
        rx_out = sx * hw * (0.58 if side == 0 else 0.72)

        if style in ("aero", "ev_aero"):
            # Aero directional EV wheel cover: 5 dark aero shield wedges + 5 swept machined directional blades
            x_cov_in = sx * hw * 0.54
            x_cov_out = sx * hw * 0.66
            for k in range(5):
                a = 2 * pi * k / 5
                # Asymmetrical aero cover petal covering ~48 deg of the 72 deg sector, leaving brake-cooling vent gap
                A.add(_wedge_petal(r * 0.16, ri * 0.89, a + 0.04, a + 0.84, x_cov_in, x_cov_out), "grille_gloss", flat=True)
                # Swept directional diamond-cut turbine vane along leading edge
                p0 = (sx * hw * 0.62, sin(a) * r * 0.16, cos(a) * r * 0.16)
                p1 = (rx_out * 0.98, sin(a + 0.34) * ri * 0.90, cos(a + 0.34) * ri * 0.90)
                A.add(_sculpted_spoke(p0, p1, r * 0.058, r * 0.038, r * 0.036, sx), "chrome")
            # Flush aero center hub bowl with lug-nut relief ring & multi-layer center medallion
            A.add(cyl(r * 0.20, r * 0.22, max(0.016, w * 0.12), 16), "grille_gloss", M(sx * hw * 0.66, 0, 0, 0, 0, sx * pi / 2))
            _add_hub_fasteners_and_medallion(
                A, r, sx * hw * 0.71, sx * hw * 0.73, sx,
                n_lug=5, lug_r=r * 0.126, cap_r=r * 0.092, nut_r=r * 0.016,
                lip_col="chrome", med_col=med_col, stud_col=stud_col, ring_seg=14,
            )
            continue

        # Recessed center hub bowl (offroad builds its own stepped lug flange & 4x4 locking dial)
        if style != "offroad":
            A.add(cyl(r * 0.165, r * 0.195, max(0.016, w * 0.16), 14), sp_mat, M(hx, 0, 0, 0, 0, pi / 2))

        if style == "alloy5twin":
            # Crisp Y / twin-5 luxury spokes: unified root stem branching cleanly into a Y-fork!
            for k in range(5):
                a = 2 * pi * k / 5
                x_mid = 0.5 * (hx + rx_out)
                p_hub = (hx, sin(a) * r * 0.14, cos(a) * r * 0.14)
                p_stem_end = (x_mid, sin(a) * r * 0.37, cos(a) * r * 0.37)
                p_fork_in = (x_mid, sin(a) * r * 0.31, cos(a) * r * 0.31)
                A.add(_sculpted_spoke(p_hub, p_stem_end, r * 0.044, r * 0.036, r * 0.042, sx), sp_mat)
                for off_a in (-0.21, 0.21):
                    p_rim = (rx_out * 0.98, sin(a + off_a) * ri * 0.92, cos(a + off_a) * ri * 0.92)
                    A.add(_sculpted_spoke(p_fork_in, p_rim, r * 0.030, r * 0.026, r * 0.040, sx), sp_mat)
        elif style == "sport":
            # Forged performance beveled split Y-spokes: sculpted root stem + V-crotch gusset + beveled flared Y-arms
            sport_mat = "chrome" if spoke_c == "alu" else sp_mat
            r_st0 = r * 0.145
            r_fk = r * 0.335
            r_rm = ri * 0.925
            x_fk = hx * 0.45 + rx_out * 0.55
            x_rm = rx_out * 0.97

            def _y_arm_loft(p_a, p_b, w_a, w_b, t_a, t_b, flare=1.0):
                secs = []
                for frac in (0.0, 0.55, 1.0):
                    px = p_a[0] + (p_b[0] - p_a[0]) * frac
                    py = p_a[1] + (p_b[1] - p_a[1]) * frac
                    pz = p_a[2] + (p_b[2] - p_a[2]) * frac
                    ww = w_a + (w_b - w_a) * frac
                    if frac > 0.8:
                        ww *= flare
                    tt = t_a + (t_b - t_a) * frac
                    dy, dz = p_b[1] - p_a[1], p_b[2] - p_a[2]
                    ln = sqrt(dy * dy + dz * dz) or 1.0
                    uy, uz = -dz / ln, dy / ln
                    xo = px + sx * tt * 0.52
                    xi = px - sx * tt * 0.48
                    sec = [
                        (xo, py - uy * ww, pz - uz * ww),
                        (xo, py + uy * ww, pz + uz * ww),
                        (xi, py + uy * ww * 0.82, pz + uz * ww * 0.82),
                        (xi, py - uy * ww * 0.82, pz - uz * ww * 0.82),
                    ]
                    secs.append(sec[::-1] if sx > 0 else sec)
                return hs_bevel(loft(secs, caps=True), off=min(0.0042, r * 0.011), seg=2, min_angle=25, profile=0.72)

            stem_mesh = _y_arm_loft((hx, 0.0, r_st0), (x_fk, 0.0, r_fk), r * 0.032, r * 0.025, r * 0.048, r * 0.044)
            arm_l_mesh = _y_arm_loft(
                (x_fk, 0.0, r_fk * 0.88),
                (x_rm, sin(0.245) * r_rm, cos(0.245) * r_rm),
                r * 0.021, r * 0.017, r * 0.042, r * 0.038, flare=1.22,
            )
            arm_r_mesh = _y_arm_loft(
                (x_fk, 0.0, r_fk * 0.88),
                (x_rm, sin(-0.245) * r_rm, cos(-0.245) * r_rm),
                r * 0.021, r * 0.017, r * 0.042, r * 0.038, flare=1.22,
            )
            crotch_mesh = hs_bevel(box(r * 0.038, r * 0.056, r * 0.052), off=min(0.004, r * 0.011), seg=2)
            for k in range(5):
                rot_m = M(0, 0, 0, -(2 * pi * k / 5), 0, 0)
                A.add(stem_mesh, sport_mat, rot_m)
                A.add(crotch_mesh, sport_mat, rot_m @ M(x_fk, 0.0, r_fk * 0.92))
                A.add(arm_l_mesh, sport_mat, rot_m)
                A.add(arm_r_mesh, sport_mat, rot_m)
        elif style == "offroad":
            # Rugged 6-spoke gunmetal offroad rim + beadlock flange studs around outer rim lip
            for k in range(6):
                a = 2 * pi * k / 6
                p0 = (hx, sin(a) * r * 0.15, cos(a) * r * 0.15)
                p1 = (rx_out * 0.95, sin(a) * ri * 0.91, cos(a) * ri * 0.91)
                A.add(_sculpted_spoke(p0, p1, r * 0.058, r * 0.046, r * 0.046, sx), sp_mat)
            for k in range(12):
                ba = 2 * pi * k / 12
                A.add(cyl(r * 0.012, r * 0.012, 0.014, 6), "alu", M(sx * hw * 0.81, sin(ba) * ri * 0.96, cos(ba) * ri * 0.96, 0, 0, pi / 2))
        else:
            # alloy5 (5-spoke sporty), alloy6 (6-spoke), alloy10 (10-spoke luxury multi-spoke)
            sp_cfg = {"alloy5": (5, 0.068, 0.048), "alloy6": (6, 0.056, 0.040), "alloy10": (10, 0.034, 0.025)}
            sp_n, w0_r, w1_r = sp_cfg.get(style, (5, 0.068, 0.048))
            for k in range(sp_n):
                a = 2 * pi * k / sp_n
                p0 = (hx, sin(a) * r * 0.14, cos(a) * r * 0.14)
                p1 = (rx_out * 0.96, sin(a) * ri * 0.91, cos(a) * ri * 0.91)
                A.add(_sculpted_spoke(p0, p1, r * w0_r, r * w1_r, r * 0.044, sx), sp_mat)

        if style == "offroad":
            _add_offroad_hub_and_locking_dial(A, r, hw, sx, sp_mat)
        else:
            _add_hub_fasteners_and_medallion(
                A, r, rx_out * 0.91, rx_out * 0.96, sx,
                n_lug=5, lug_r=r * 0.118, cap_r=r * 0.084, nut_r=r * 0.018,
                lip_col=sp_mat, med_col=med_col, stud_col=stud_col, ring_seg=14,
            )
    if valve:
        if side != 0:
            va_map = {"aero": -0.19, "ev_aero": -0.19, "alloy6": -0.524, "offroad": -0.524, "alloy10": -0.314}
            va = va_map.get(style, -0.628)
            _add_schrader_valve(A, r, ri, s_out * hw * 0.50, ri * 0.888, s_out, va, tilt_x=0.34)
        else:
            va_moto = {"alloy6": -1.571, "alloy10": -2.199}
            _add_schrader_valve(A, r, ri, 0.0, ri * 0.862, 1, va_moto.get(style, -1.885), tilt_x=0.28)


class RawPbrPart:
    """Pre-built UV-mapped mesh part with an embedded WebP PBR material definition for ArticulatedVB."""

    def __init__(self, name, V, loops_spec, tris, material_spec=None, tint=None):
        self.name = name
        self.V = list(V)
        # loops_spec: list of (vi, normal, rgba, uv) matching vertex-corner indices in tris
        self.loops_spec = list(loops_spec)
        self.tris = [tuple(t) for t in tris]
        self.F = self.tris
        self.material_spec = dict(material_spec) if material_spec else None
        self.tint = list(tint or [])

    def build(self, _col=None):
        V = self.V
        return {
            "name": self.name,
            "loops": [(V[vi], nrm, rgba) for vi, nrm, rgba, _ in self.loops_spec],
            "uv": [uv for _, _, _, uv in self.loops_spec],
            "tris": self.tris,
            "tint": list(self.tint),
            "material_spec": dict(self.material_spec) if self.material_spec else None,
        }


class PivotHandle:
    """World-space authored parts attached to a named kinematic GLB pivot (door, trunk, kickstand, steer, crane)."""

    def __init__(self, vid, name, parent="root", pos=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), extras=None):
        self.vid = vid
        self.name = name
        self.parent = parent
        self.pos = tuple(float(c) for c in pos)
        self.rot = tuple(float(c) for c in rot)
        self.extras = dict(extras or {})
        self.parts = {}

    def part(self, sub="main"):
        key = self.name if sub == "main" else f"{self.name}_{sub}"
        if key not in self.parts:
            self.parts[key] = Asset(f"{self.vid}_{key}", self.vid, ground=False, pbr=True)
        return self.parts[key]

    def glass(self):
        return self.part("glass")


class ArticulatedVB:
    """Articulated vehicle builder supporting kinematic hinges (doors, trunks, kickstands, booms),
    steering wheels, wheel arrays, pedal cranks, calibrated multi-seat anchors, and license plates."""

    def __init__(self, vid, spec=None):
        self.vid = vid
        self.spec = spec or {}
        self.parts = {}
        self.pivots = []
        self._pivot_map = {}
        self.wheels = []
        self.anchors = {}
        self.plates = {}
        self.steer = None
        self.steering = None
        self.crank = None
        self.kickstand_meta = None
        self._uniform_scale = 1.0

    def part(self, name, ground=False):
        if name not in self.parts:
            self.parts[name] = Asset(f"{self.vid}_{name}", self.vid, ground=ground, pbr=True)
        return self.parts[name]

    def pivot(self, name, parent="root", pos=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), extras=None):
        if name in self._pivot_map:
            return self._pivot_map[name]
        h = PivotHandle(self.vid, name, parent=parent, pos=pos, rot=rot, extras=extras)
        self.pivots.append(h)
        self._pivot_map[name] = h
        return h

    def add_hinged_door(self, name, hinge_pos, open_axis="y", open_angle=1.05, kind="hinged", slide_dir=None):
        """Create a door pivot (`door_fl`, `door_fr`, `door_rl`, `door_rr`, `door_f`, `door_m`).
        For sliding doors (MPVs/minibuses), kind='slide' with slide_dir=(dx, dy, dz) in meters.
        """
        extras = {"joint": "door", "doorKind": kind, "openAxis": open_axis, "openAngle": round(float(open_angle), 4)}
        if slide_dir is not None:
            extras["slideDir"] = [round(float(c), 4) for c in slide_dir]
        return self.pivot(name, parent="root", pos=hinge_pos, extras=extras)

    def add_trunk(self, name="trunk", hinge_pos=(0.0, 1.0, -1.8), open_axis="x", open_angle=-1.05, kind="decklid"):
        extras = {"joint": "trunk", "trunkKind": kind, "openAxis": open_axis, "openAngle": round(float(open_angle), 4)}
        return self.pivot(name, parent="root", pos=hinge_pos, extras=extras)

    def set_kickstand(self, pivot_pos, fx=0.25, fz_off=-0.16, lean_rz=-0.145, strut_r=0.011):
        """Add an articulated 2W left-side kickstand (`kickstand` pivot) in retracted horizontal-back pose
        at angle 0, with exact deployed quaternion rotation & foot contact touching y = 0 at Rz(lean_rz)."""
        px, py, pz = (float(c) for c in pivot_pos)
        fz = pz + fz_off
        # When whole vehicle rotates by Rz(lean_rz), (fx, fy, 0) lands at y = fx*sin(lean_rz) + fy*cos(lean_rz) = 0
        fy = max(0.008, -fx * math.tan(lean_rz))
        v_dep = Vector((fx - px, fy - py, fz - pz))
        length = max(0.14, v_dep.length)
        # Retracted rest vector: tucked neatly backward & slightly upward/inward along swingarm
        v_ret = Vector((0.025, 0.022, -1.0)).normalized() * length
        q_dep = v_ret.normalized().rotation_difference(v_dep.normalized())
        e_dep = q_dep.to_euler("XYZ")

        kh = self.pivot(
            "kickstand",
            parent="root",
            pos=(px, py, pz),
            extras={
                "joint": "kickstand",
                "deployedRot": [round(float(e_dep.x), 4), round(float(e_dep.y), 4), round(float(e_dep.z), 4)],
                "deployedQuat": [round(float(q_dep.x), 4), round(float(q_dep.y), 4), round(float(q_dep.z), 4), round(float(q_dep.w), 4)],
                "leanRz": round(float(lean_rz), 4),
                "footLocal": [round(float(v_ret.x), 4), round(float(v_ret.y), 4), round(float(v_ret.z), 4)],
                "pivotPos": [round(px, 4), round(py, 4), round(pz, 4)],
            },
        )
        m_part = kh.part()
        p0 = (px, py, pz)
        p1 = (px + v_ret.x, py + v_ret.y, pz + v_ret.z)
        m_part.add(sweep([p0, p1], strut_r, 8), "steel_dark")
        m_part.add(cyl(strut_r * 1.4, strut_r * 1.4, 0.026, 8), "steel", M(*p0, 0, 0, pi / 2))
        m_part.add(box(0.044, 0.012, 0.048), "steel_dark", M(*p1), flat=True)
        # Small spring hook tangent
        m_part.add(sweep([p0, (px - 0.02, py + 0.03, pz + 0.04)], strut_r * 0.45, 5), "chrome")
        self.kickstand_meta = {
            "pivot": [round(px, 4), round(py, 4), round(pz, 4)],
            "lean_rz": round(float(lean_rz), 4),
            "length": round(length, 4),
            "deployed_rot": [round(float(e_dep.x), 4), round(float(e_dep.y), 4), round(float(e_dep.z), 4)],
        }
        return kh

    def wheel(self, name, pos, r, w, steer=False, under=None, style="alloy5", **kw):
        """Build a style-dispatched wheel onto `self.wheels` (including EV aero & caliper trims from `self.spec`)."""
        A = Asset(f"{self.vid}_{name}", self.vid, ground=False, pbr=True)
        sp = self.spec
        vid = sp.get("id", "")
        st = sp.get("style", {})
        cat = sp.get("category", "")
        if cat == "car":
            brand = sp.get("brand", "")
            body = st.get("body", "")
            is_ev = bool(
                st.get("aero_ev")
                or st.get("ev")
                or vid in (
                    "car_vinfast_vf5", "car_vinfast_vf6", "car_vinfast_vf7",
                    "car_vinfast_vf8", "car_vinfast_vf9", "car_vinfast_vfe34",
                    "car_vinfast_limo_green", "car_kia_ev9", "car_bmw_i3", "car_byd_atto3",
                )
            )
            is_exotic_gold = bool(
                brand in ("Lamborghini", "Aston Martin", "Bentley", "Maserati", "Rolls-Royce")
                or vid in ("car_audi_r8",)
            )
            is_sport_red = bool(
                body in ("supercar", "coupe", "roadster")
                or style == "sport"
                or kw.get("show_caliper")
                or vid in (
                    "car_porsche_taycan", "car_porsche_cayenne", "car_porsche_macan",
                    "car_porsche_panamera", "car_bmw_m3", "car_merc_g_class",
                    "car_subaru_wrx", "car_ford_mustang", "car_chevy_camaro", "car_vw_golf",
                )
            )
            if is_ev and style not in ("steel_cap", "offroad"):
                style = "aero"
            elif vid == "car_vinfast_vf3":
                kw.setdefault("rim", "chrome_dark")
                kw.setdefault("spoke_c", "chrome_dark")

            # Color-coded calipers: gold/red on exotics & sports, satin silver/charcoal on commuters
            if is_exotic_gold:
                kw.setdefault("caliper", "gold_leaf")
            elif is_sport_red:
                kw.setdefault("caliper", "plastic_red")
            elif is_ev or style in ("alloy5twin", "alloy10"):
                kw.setdefault("caliper", "chrome_dark")
            elif style == "offroad":
                kw.setdefault("caliper", "steel_dark")
            else:
                kw.setdefault("caliper", "alu")
        if style == "heavy" and steer:
            kw.setdefault("steer", True)
            is_anodized = any(tag in vid for tag in ("howo", "sinotruk", "faw", "foton", "garbage", "crane"))
            kw.setdefault("hub_finish", "anodized" if is_anodized else "chrome")
        wheel_styled(A, r, w, style=style, **kw)
        self.wheels.append(dict(name=name, pos=tuple(pos), r=float(r), w=float(w), steer=bool(steer), asset=A, under=under))

    def plate(self, kind, pos, rot=(0.0, 0.0, 0.0), size=(0.33, 0.165)):
        self.plates[f"plate_{kind}"] = dict(pos=tuple(pos), rot=tuple(rot), size=tuple(size))

    def set_crank(self, pos, arm_r, pedals, crank_asset, pedal_l_asset, pedal_r_asset):
        self.crank = dict(pos=tuple(pos), arm_r=float(arm_r), pedals=pedals, crank_asset=crank_asset, pedal_l_asset=pedal_l_asset, pedal_r_asset=pedal_r_asset)

    def scale(self, k):
        """Uniformly scale geometry, wheels, pivots, crank, seats & plates (e.g., 2W KB=1.18)."""
        self._uniform_scale *= k
        assets = list(self.parts.values()) + [w["asset"] for w in self.wheels]
        for ph in self.pivots:
            assets += list(ph.parts.values())
        if self.crank:
            assets += [self.crank["crank_asset"], self.crank["pedal_l_asset"], self.crank["pedal_r_asset"]]
        for A in assets:
            A.V = [tuple(c * k for c in v) for v in A.V]
        for w in self.wheels:
            w["pos"] = tuple(c * k for c in w["pos"])
            w["r"] *= k
            w["w"] *= k
        for ph in self.pivots:
            ph.pos = tuple(c * k for c in ph.pos)
            if "pivotPos" in ph.extras:
                ph.extras["pivotPos"] = [round(c * k, 4) for c in ph.extras["pivotPos"]]
            if "footLocal" in ph.extras:
                ph.extras["footLocal"] = [round(c * k, 4) for c in ph.extras["footLocal"]]
            if "slideDir" in ph.extras:
                ph.extras["slideDir"] = [round(c * k, 4) for c in ph.extras["slideDir"]]
        if self.kickstand_meta:
            self.kickstand_meta["pivot"] = [round(c * k, 4) for c in self.kickstand_meta["pivot"]]
            self.kickstand_meta["length"] = round(self.kickstand_meta["length"] * k, 4)
        if self.crank:
            self.crank["pos"] = tuple(c * k for c in self.crank["pos"])
            self.crank["arm_r"] *= k
            self.crank["pedals"] = {sd: tuple(c * k for c in p) for sd, p in self.crank["pedals"].items()}
        self.anchors = {a: tuple(c * k for c in p) for a, p in self.anchors.items()}
        self.plates = {n: dict(pos=tuple(c * k for c in pl["pos"]), rot=pl["rot"], size=tuple(s * k for s in pl["size"])) for n, pl in self.plates.items()}
        if self.steer:
            self.steer["pos"] = tuple(c * k for c in self.steer["pos"])
        if self.steering:
            self.steering["pos"] = tuple(c * k for c in self.steering["pos"])

    def _pivot_world_mat(self, name, cache):
        if name in cache:
            return cache[name]
        if name == "root":
            m = Matrix.Identity(4)
        elif name == "steer" and self.steer:
            sp = Vector(self.steer["pos"])
            m = Matrix.Translation(sp) @ E(*self.steer["rake"] if isinstance(self.steer["rake"], (tuple, list)) else (self.steer["rake"], 0.0, 0.0)).to_matrix().to_4x4()
        elif name == "steering" and self.steering:
            sp = Vector(self.steering["pos"])
            tl = self.steering["tilt"]
            m = Matrix.Translation(sp) @ E(*(tl if isinstance(tl, (tuple, list)) else (tl, 0.0, 0.0))).to_matrix().to_4x4()
        else:
            ph = self._pivot_map[name]
            pm = self._pivot_world_mat(ph.parent, cache)
            m = pm @ Matrix.Translation(Vector(ph.pos)) @ E(*ph.rot).to_matrix().to_4x4()
        cache[name] = m
        return m

    def emit_to_glb(self, g: GLB, col):
        """Build all Blender meshes, bake AO, convert pivot parts to local space, and write GLB nodes."""
        vid = self.vid
        spec = self.spec
        cat = spec.get("category", "car")
        root = g.node(vid, None, extras={"kind": "vehicle", "id": vid, "category": cat})
        node_map = {"root": root}
        world_mats = {"root": Matrix.Identity(4)}
        tris = verts = 0
        all_pts = []

        def _collect_pts(asset):
            for v in asset.V:
                all_pts.append(v)

        if self.steer:
            sp = Vector(self.steer["pos"])
            rk = self.steer["rake"]
            rake_e = rk if isinstance(rk, (tuple, list)) else (rk, 0.0, 0.0)
            node_map["steer"] = g.node(
                f"{vid}_steer",
                root,
                translation=list(sp),
                rotation=list_q(E(*rake_e)),
                extras={"joint": "steer", "rake": float(rk[0] if isinstance(rk, (tuple, list)) else rk)},
            )
            world_mats["steer"] = Matrix.Translation(sp) @ E(*rake_e).to_matrix().to_4x4()

        if self.steering:
            sp = Vector(self.steering["pos"])
            tl = self.steering["tilt"]
            tilt_e = tl if isinstance(tl, (tuple, list)) else (tl, 0.0, 0.0)
            node_map["steering"] = g.node(
                f"{vid}_steering",
                root,
                translation=list(sp),
                rotation=list_q(E(*tilt_e)),
                extras={"joint": "steering"},
            )
            world_mats["steering"] = Matrix.Translation(sp) @ E(*tilt_e).to_matrix().to_4x4()

        has_embedded_pbr = False

        def _resolve_rec_mat(rec):
            nonlocal has_embedded_pbr
            ms = rec.pop("material_spec", None)
            if ms:
                rec["material"] = g.add_pbr_material(**ms)
                has_embedded_pbr = True

        # Static parts (steer, steer_glass, steering are converted relative to their pivots; others under root)
        for name, A in self.parts.items():
            if not A.F:
                continue
            _collect_pts(A)
            rec = A.build(col)
            _resolve_rec_mat(rec)
            if name in ("steer", "steer_glass") and "steer" in node_map:
                inv = world_mats["steer"].inverted()
                inv3 = inv.to_3x3()
                rec["loops"] = [(tuple(inv @ Vector(p)), tuple((inv3 @ Vector(n)).normalized()), c) for p, n, c in rec["loops"]]
                leaf_name = f"{vid}_steer_mesh" if name == "steer" else f"{vid}_{name}"
                g.leaf(rec, node_map["steer"], leaf_name, extras={"part": name, "tint": rec["tint"]})
            elif name == "steering" and "steering" in node_map:
                inv = world_mats["steering"].inverted()
                # steering part is typically authored in steering local space, detect if centered near origin:
                xs = [p[0] for p in A.V]
                zs = [p[2] for p in A.V]
                if max(abs(x) for x in xs) < 0.35 and max(abs(z) for z in zs) < 0.35:
                    pass
                else:
                    inv3 = inv.to_3x3()
                    rec["loops"] = [(tuple(inv @ Vector(p)), tuple((inv3 @ Vector(n)).normalized()), c) for p, n, c in rec["loops"]]
                g.leaf(rec, node_map["steering"], f"{vid}_steering_mesh", extras={"part": name, "tint": rec["tint"]})
            else:
                g.leaf(rec, root, f"{vid}_{name}", extras={"part": name, "tint": rec["tint"]})
            tris += rec["tri_count"]
            verts += rec["verts"]

        # Articulated pivots (doors, trunks, kickstands, booms, drums, etc.)
        joints_meta = []
        if "steer" in node_map:
            joints_meta.append({"name": "steer", "joint": "steer"})
        if "steering" in node_map:
            joints_meta.append({"name": "steering", "joint": "steering"})

        for ph in self.pivots:
            p_node = node_map.get(ph.parent, root)
            pm = self._pivot_world_mat(ph.parent, world_mats)
            wm = self._pivot_world_mat(ph.name, world_mats)
            lm = pm.inverted() @ wm
            t_loc, r_loc, _ = lm.decompose()
            p_idx = g.node(
                f"{vid}_{ph.name}",
                p_node,
                translation=[float(c) for c in t_loc],
                rotation=list_q(r_loc),
                extras=ph.extras,
            )
            node_map[ph.name] = p_idx
            inv = wm.inverted()
            inv3 = inv.to_3x3()
            for sub_name, A in ph.parts.items():
                if not A.F:
                    continue
                _collect_pts(A)
                rec = A.build(col)
                _resolve_rec_mat(rec)
                rec["loops"] = [(tuple(inv @ Vector(p)), tuple((inv3 @ Vector(n)).normalized()), c) for p, n, c in rec["loops"]]
                g.leaf(rec, p_idx, f"{vid}_{sub_name}_mesh" if not sub_name.endswith("_glass") else f"{vid}_{sub_name}", extras={"part": sub_name, "tint": rec["tint"]})
                tris += rec["tri_count"]
                verts += rec["verts"]
            joints_meta.append({"name": ph.name, **ph.extras})

        # Wheels
        wheels_meta = []
        for w in self.wheels:
            if not w["asset"].F:
                continue
            pos = Vector(w["pos"])
            for v in w["asset"].V:
                all_pts.append(tuple(pos + Vector(v)))
            rec = w["asset"].build(col)
            _resolve_rec_mat(rec)
            parent_name = w["under"] or "root"
            parent_idx = node_map.get(parent_name, root)
            if parent_name != "root" and parent_name in world_mats:
                local = world_mats[parent_name].inverted() @ pos
            else:
                local = pos
            wn = g.node(
                f"{vid}_{w['name']}",
                parent_idx,
                translation=[float(c) for c in local],
                extras={"joint": "wheel", "r": round(w["r"], 4), "steer": bool(w["steer"] or w["under"] == "steer")},
            )
            g.leaf(rec, wn, f"{vid}_{w['name']}_mesh")
            wheels_meta.append(dict(node=w["name"], r=round(w["r"], 4), steer=bool(w["steer"] or w["under"] == "steer"), pos=[round(float(c), 3) for c in pos]))
            tris += rec["tri_count"]
            verts += rec["verts"]

        # Crank & Pedals (bicycles / e-bikes / mopeds / xichlo)
        crank_meta = None
        if self.crank:
            cr = self.crank
            cn = g.node(f"{vid}_crank", root, translation=[float(c) for c in cr["pos"]], extras={"joint": "crank", "r": round(cr["arm_r"], 4)})
            if cr["crank_asset"].F:
                for v in cr["crank_asset"].V:
                    all_pts.append(tuple(Vector(cr["pos"]) + Vector(v)))
                crec = cr["crank_asset"].build(col)
                g.leaf(crec, cn, f"{vid}_crank_mesh")
                tris += crec["tri_count"]
                verts += crec["verts"]
            for sd, pr_asset in (("L", cr["pedal_l_asset"]), ("R", cr["pedal_r_asset"])):
                p_off = Vector(cr["pos"]) + Vector(cr["pedals"][sd])
                for v in pr_asset.V:
                    all_pts.append(tuple(p_off + Vector(v)))
                pn = g.node(f"{vid}_pedal_{sd}", cn, translation=[float(c) for c in cr["pedals"][sd]], extras={"joint": f"pedal_{sd}"})
                if pr_asset.F:
                    prec = pr_asset.build(col)
                    g.leaf(prec, pn, f"{vid}_pedal_{sd}_mesh")
                    tris += prec["tri_count"]
                    verts += prec["verts"]
            crank_meta = dict(pos=[round(float(c), 3) for c in cr["pos"]], r=round(cr["arm_r"], 4))
            joints_meta.append({"name": "crank", "joint": "crank"})

        # Seat / grip / foot anchors
        anchors_meta = {}
        for k, p in self.anchors.items():
            g.node(f"{vid}_{k}", root, translation=[float(c) for c in p], extras={"anchor": k})
            anchors_meta[k] = [round(float(c), 3) for c in p]

        # Plates
        plates_meta = {}
        for pk, pl in self.plates.items():
            g.node(
                f"{vid}_{pk}",
                root,
                translation=[float(c) for c in pl["pos"]],
                rotation=list_q(E(*pl["rot"])),
                extras={"plate": pk.split("_", 1)[1], "size": [round(float(s), 4) for s in pl["size"]]},
            )
            plates_meta[pk] = {
                "pos": [round(float(c), 4) for c in pl["pos"]],
                "rot": [round(float(r), 4) for r in pl["rot"]],
                "size": [round(float(s), 4) for s in pl["size"]],
            }

        lo = [min(p[i] for p in all_pts) for i in range(3)]
        hi = [max(p[i] for p in all_pts) for i in range(3)]
        zs = [w["pos"][2] for w in self.wheels]
        clip_main = spec.get("clip", "drive")
        seats_meta = {}
        for k in anchors_meta:
            if not k.startswith("seat"):
                continue
            if k == "seat":
                seats_meta[k] = clip_main
            elif cat in ("bicycle", "ebike", "moto"):
                seats_meta[k] = "pillion"
            else:
                seats_meta[k] = "passenger"

        has_rm_pbr = bool(
            any(getattr(a, "pbr", False) for a in self.parts.values())
            or any(getattr(a, "pbr", False) for ph in self.pivots for a in ph.parts.values())
        )
        tier = spec.get("tier") or ("cc0" if spec.get("cc0") else ("ai_mv" if has_embedded_pbr else "hard_surface"))
        return {
            "id": vid,
            "name": spec.get("name", vid),
            "brand": spec.get("brand", ""),
            "country": spec.get("country", ""),
            "era": spec.get("era", ""),
            "pdf_section": spec.get("pdf_section", ""),
            "pack": spec.get("pack", ""),
            "category": cat,
            "chassis": spec.get("chassis", cat),
            "dims_m": spec.get("dims_m", [round(hi[2] - lo[2], 3), round(hi[0] - lo[0], 3), round(hi[1] - lo[1], 3)]),
            "actual_size": [round(hi[i] - lo[i], 3) for i in range(3)],
            "bbox_min": [round(lo[i], 4) for i in range(3)],
            "bbox_max": [round(hi[i], 4) for i in range(3)],
            "wheelbase": round(max(zs) - min(zs), 3) if zs else 0.0,
            "seats": seats_meta,
            "anchors": anchors_meta,
            "joints": joints_meta,
            "kickstand": self.kickstand_meta,
            "crank": crank_meta,
            "wheels": wheels_meta,
            "plates": plates_meta,
            "paints": spec.get("paints", []),
            "colors": spec.get("colors", ["#d8dde2", "#1e2128", "#b42424"]),
            "vn_law_class": spec.get("vn_law_class", ""),
            "vn_law_sub": spec.get("vn_law_sub", ""),
            "ref_sheet": spec.get("ref_sheet"),
            "ref_exact": bool(spec.get("ref_exact", False)),
            "tier": tier,
            "pbr": bool(has_embedded_pbr or has_rm_pbr),
            "has_6view": _has_6view_ref(vid),
            "glass": any(k == "glass" or k.endswith("_glass") for k in list(self.parts) + [s for ph in self.pivots for s in ph.parts]),
            "verts": verts,
            "tris": tris,
        }


def build_vehicle(sp, builder_fn, out_dir, *, reset_scene=True):
    """Compile one vehicle spec into standalone `<out_dir>/veh-<id>.glb.gz` and return its metadata dict."""
    import gzip

    if reset_scene:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.preferences.filepaths.save_version = 0
    col = bpy.data.collections.new(sp["id"])
    bpy.context.scene.collection.children.link(col)
    g = GLB()
    B = ArticulatedVB(sp["id"], sp)
    builder_fn(B, sp)
    vmeta = B.emit_to_glb(g, col)
    os.makedirs(out_dir, exist_ok=True)
    fname = f"veh-{sp['id']}.glb.gz"
    out_path = os.path.join(out_dir, fname)
    raw = g.write(None)
    gz = gzip.compress(raw, 9, mtime=0)
    tmp_path = f"{out_path}.tmp.{os.getpid()}"
    with open(tmp_path, "wb") as f:
        f.write(gz)
    os.replace(tmp_path, out_path)
    vmeta["file"] = fname
    vmeta["glb_bytes"] = len(raw)
    vmeta["bytes"] = len(gz)
    return vmeta


def build_pack(pack_name, specs, builder_fn, out_dir):
    """Compile a list of vehicle specs into standalone `<out_dir>/veh-<id>.glb.gz` files and return per-vehicle pack metadata."""
    os.makedirs(out_dir, exist_ok=True)
    meta_map = {}
    for sp in specs:
        meta_map[sp["id"]] = build_vehicle(sp, builder_fn, out_dir, reset_scene=True)
    legacy_pack = os.path.join(out_dir, f"{pack_name}.glb.gz")
    if os.path.exists(legacy_pack) and not os.path.islink(legacy_pack):
        os.unlink(legacy_pack)
    ids = [sp["id"] for sp in specs]
    total_glb = sum(m["glb_bytes"] for m in meta_map.values())
    total_gz = sum(m["bytes"] for m in meta_map.values())
    print(f"pack {pack_name}: {len(specs)} standalone vehicles, glb={total_glb} B, gz={total_gz} B ({out_dir})")
    return {
        "pack": pack_name,
        "layout": "per_vehicle",
        "ids": ids,
        "count": len(specs),
        "glb_bytes": total_glb,
        "bytes": total_gz,
        "vehicles": meta_map,
    }
