"""Modelling helpers for the role-play asset kit (tools/blender/vnkit.py). Pure Python geometry in three.js space
(x right, y up, z forward = the model's front), so numbers port 1:1 from web/js/ext/game/world.js. Blender is used
for bevels, normals (sharp by angle), the icosphere and to keep a .blend copy of every model.

A part = (verts, faces); an Asset collects parts with a colour, a tint code (0 keep, 1 instance paint A, 2 paint B,
as merge()/tinted() in world.js) and a flat flag, then bakes ambient occlusion into the vertex colours (BVH rays,
optional ground plane) and writes everything for the GLB writer (glb.py)."""
import math
import os
import re
import sys
from math import atan2, sin, cos, pi

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

from vnkit_trim import (  # noqa: E402
    ALL_SHEETS, BANDS, material_sheet, resolve_band, sheet_size, trim_uv, band_material, band_tile, trim_material_defs,
)

# three space -> Blender space (x, y, z) -> (x, -z, y), and back
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
CI = C.inverted()


def hexc(h):
    return tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))


# --- materials (culture3d): name -> (sRGB colour, roughness, metalness). A part added with a name from MAT instead of a
# hex colour carries its roughness / metalness; an asset with any such part also exports them per vertex (GLB attribute
# _RM, uint8 rough, metal) and gets them as a corner colour "RM" in the .blend (the PBR inputs the look stream bakes from).
# Values are our own (measured by eye against reference photos, not copied from any texture set).
RM0 = (0.8, 0.0)  # a plain hex colour: matte dielectric (what the Lambert kit material shows)
MAT = {
    "paint": ("#ffffff", 0.32, 0.0),        # tinted car/moto paint (the instance paint multiplies the white)
    "paint_matte": ("#ffffff", 0.50, 0.0),  # tinted satin/matte plastic & painted panels
    "chrome": ("#d8dade", 0.12, 1.0),
    "alu": ("#b9bdc2", 0.32, 1.0),          # brushed / cast aluminium (wheels, cases)
    "steel": ("#8c9096", 0.42, 1.0),
    "steel_dark": ("#3c3f44", 0.52, 0.9),
    "bronze": ("#6c5838", 0.34, 0.90),      # cast temple bronze (incense urns, bells, statues)
    "bronze_patina": ("#566e5e", 0.58, 0.62),  # aged green-verdigris temple bronze / copper roofs
    "brass": ("#cfa240", 0.25, 0.95),       # polished brass fittings, candlesticks, finials
    "copper": ("#b5643e", 0.28, 0.95),      # hammered copper alembics & roof trim
    "rust": ("#7a4a2e", 0.88, 0.32),
    "rubber": ("#1e1d1c", 0.90, 0.0),
    "tyre": ("#232120", 0.86, 0.0),
    "vinyl": ("#2a2622", 0.50, 0.0),        # seat vinyl
    "plastic_black": ("#222428", 0.45, 0.0),
    "glass": ("#2a3a46", 0.05, 0.0),
    "glass_lamp": ("#f6f1dc", 0.08, 0.0),
    "lens_red": ("#b42a24", 0.12, 0.0),
    "lens_amber": ("#e8902a", 0.12, 0.0),
    "beacon": ("#e03434", 0.10, 0.0),
    "bamboo": ("#c9a66b", 0.52, 0.0),
    "bamboo_old": ("#9c8158", 0.72, 0.0),
    "rattan": ("#b8925a", 0.68, 0.0),
    "leaf_hat": ("#e6d5a2", 0.68, 0.0),     # dried palm leaf of a nón lá
    "wood": ("#8a5a34", 0.68, 0.0),
    "wood_dark": ("#5a3a22", 0.72, 0.0),
    "wood_weathered": ("#7d6a55", 0.86, 0.0),
    "wood_lacquer_red": ("#8e1f17", 0.22, 0.0),
    "lacquer_black": ("#1e1815", 0.18, 0.0),  # glossy sơn mài lacquered panels & boards
    "lacquer_gold": ("#d6a83a", 0.22, 0.88),  # sơn thếp vàng relief trim
    "gold_leaf": ("#d4a63a", 0.26, 1.0),
    "tar": ("#2b2620", 0.38, 0.0),          # dầu rái / hắc ín damp caulked hull coating
    "hull_damp": ("#322c24", 0.24, 0.0),    # wet river waterline planking
    "hull_wood": ("#6b4428", 0.56, 0.0),    # oiled timber vessel hull
    "ceramic_glaze": ("#5b4a32", 0.15, 0.0),
    "ceramic_white": ("#edeae2", 0.20, 0.0),  # porcelain / ceramic insulators / bowls
    "terracotta": ("#a85a36", 0.88, 0.0),
    "terracotta_matte": ("#a85432", 0.88, 0.0),
    "plastic_red": ("#c8302a", 0.34, 0.0),
    "plastic_blue": ("#2a62b0", 0.34, 0.0),
    "fabric": ("#ffffff", 0.90, 0.0),
    "canvas": ("#d8cfb8", 0.90, 0.0),
    "straw": ("#d9bf6e", 0.94, 0.0),
    "rice_grain": ("#d8b44a", 0.88, 0.0),
    "concrete": ("#a8a49c", 0.93, 0.0),
    "stone": ("#8f8c86", 0.90, 0.0),
    "stone_weathered": ("#78756e", 0.92, 0.0),
    "stone_moss": ("#58634e", 0.95, 0.0),   # damp mossy stone / tidal limestone
    "brick": ("#9c4a30", 0.90, 0.0),
    "water": ("#3d5a5a", 0.04, 0.0),
    "sign_red": ("#d3262a", 0.26, 0.0),     # crisp retro-reflective sheeting
    "sign_blue": ("#1f5fa8", 0.26, 0.0),
    "sign_yellow": ("#f4c20d", 0.26, 0.0),
    "sign_white": ("#f2f2ee", 0.26, 0.0),
    "sign_lacquer": ("#f4f2ec", 0.16, 0.0),  # glossy backlit / enameled signboard face
    "galv": ("#a9adb0", 0.46, 0.85),        # galvanised post
    "leaf_glossy": ("#3f7a3a", 0.38, 0.0),
    "leaf_matte": ("#5a8f42", 0.56, 0.0),
    "leaf_palm": ("#4c8a36", 0.42, 0.0),
    "leaf_rice": ("#5c9e42", 0.62, 0.0),
    "petal_soft": ("#f4d8e4", 0.42, 0.0),
    "bark_smooth": ("#7c7060", 0.72, 0.0),
    "bark_fissured": ("#5e4e3f", 0.88, 0.0),
    "bark_palm": ("#8c7a64", 0.82, 0.0),
    "bark_bamboo": ("#7a9a3c", 0.44, 0.0),
    "soil_wet": ("#3a3026", 0.76, 0.0),
    "soil_dry": ("#8a6a4a", 0.92, 0.0),
    "salt_crystal": ("#f2f4f0", 0.32, 0.0),
}


def _noise3(x, y, z, seed=0):
    """Smooth value noise in 0..1 (trilinear over a hashed integer lattice); for baked wear and grime."""
    import math as _m
    xi, yi, zi = _m.floor(x), _m.floor(y), _m.floor(z)
    fx, fy, fz = x - xi, y - yi, z - zi
    fx, fy, fz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)

    def h(i, j, k):
        n = (i * 73856093) ^ (j * 19349663) ^ (k * 83492791) ^ (seed * 2654435761)
        n = (n ^ (n >> 13)) * 1274126177
        return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0
    v = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (fx if dx else 1 - fx) * (fy if dy else 1 - fy) * (fz if dz else 1 - fz)
                v += w * h(xi + dx, yi + dy, zi + dz)
    return v


def M(x=0, y=0, z=0, rx=0, ry=0, rz=0, sx=1, sy=None, sz=None):
    """Like world.js M(): translate @ (Rx @ Ry @ Rz, three's Euler XYZ) @ scale."""
    sy = sx if sy is None else sy
    sz = sx if sz is None else sz
    R = Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rz, 4, 'Z')
    S = Matrix.Diagonal((sx, sy, sz, 1))
    return Matrix.Translation((x, y, z)) @ R @ S


# --- primitives (closed meshes; orientation is fixed afterwards by signed volume) ---------------------------------
def lathe(prof, seg=12, phase=0.0):
    """Revolve [(r, y), ...] (bottom to top) around y. r = 0 makes a pole; open ends get a cap."""
    V, F, rings = [], [], []
    for r, y in prof:
        if r <= 1e-6:
            rings.append([len(V)])
            V.append((0.0, y, 0.0))
        else:
            ring = []
            for i in range(seg):
                a = phase + 2 * pi * i / seg
                ring.append(len(V))
                V.append((r * sin(a), y, r * cos(a)))
            rings.append(ring)
    for A, B in zip(rings, rings[1:]):
        if len(A) == 1 and len(B) == 1:
            continue
        for i in range(seg):
            j = (i + 1) % seg
            if len(A) == 1:
                F.append((A[0], B[j], B[i]))
            elif len(B) == 1:
                F.append((A[i], A[j], B[0]))
            else:
                F.append((A[i], A[j], B[j], B[i]))
    if len(rings[0]) > 1:
        F.append(tuple(reversed(rings[0])))
    if len(rings[-1]) > 1:
        F.append(tuple(rings[-1]))
    return V, F


def cyl(rt, rb, h, seg=10, phase=0.0):
    """A cylinder/frustum along y, centred (three's CylinderGeometry argument order)."""
    return lathe([(rb, -h / 2), (rt, h / 2)], seg, phase)


def cone(r, h, seg=10, phase=0.0):
    return lathe([(r, -h / 2), (0, h / 2)], seg, phase)


def sphere(r, seg=12, rings=8, y0=-1.0, y1=1.0):
    """A uv sphere; y0/y1 in -1..1 clip it (a dome is y0=0)."""
    prof = []
    for k in range(rings + 1):
        t = -pi / 2 + pi * k / rings
        y = sin(t)
        if y < y0 - 1e-6 or y > y1 + 1e-6:
            continue
        prof.append((r * cos(t), r * y))
    if prof[0][1] > -r + 1e-6 and y0 > -1:
        prof[0] = (prof[0][0], r * y0)
    return lathe(prof, seg)


def capsule(r, L, seg=10, rings=6):
    """A capsule along y: length L between the two hemisphere centres."""
    h = max(1, rings // 2)
    prof = [(r * cos(t), r * sin(t) - L / 2) for t in (-pi / 2 + pi / 2 * k / h for k in range(h + 1))]
    prof += [(r * cos(t), r * sin(t) + L / 2) for t in (pi / 2 * k / h for k in range(h + 1))]
    return lathe(prof, seg)


def box(w, h, l):
    x, y, z = w / 2, h / 2, l / 2
    V = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)]
    return V, F


def loft(sections, caps=True):
    """Join closed sections (lists of 3D points, same count) with quads; cap both ends."""
    V, F, n = [], [], len(sections[0])
    for s in sections:
        V.extend(tuple(p) for p in s)
    for k in range(len(sections) - 1):
        a, b = k * n, (k + 1) * n
        for i in range(n):
            j = (i + 1) % n
            F.append((a + i, a + j, b + j, b + i))
    if caps:
        F.append(tuple(range(n - 1, -1, -1)))
        F.append(tuple(range((len(sections) - 1) * n, len(sections) * n)))
    return V, F


def sweep(pts, radius, seg=8, scale_y=1.0):
    """A tube along pts [(x, y, z)...]; radius = number or list per point (parallel-transport frames)."""
    pts = [Vector(p) for p in pts]
    rad = radius if isinstance(radius, (list, tuple)) else [radius] * len(pts)
    secs, prev_n = [], None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if prev_n is None:
            up = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
            nrm = t.cross(up).normalized()
        else:
            nrm = (prev_n - t * prev_n.dot(t)).normalized()
        prev_n = nrm
        bi = t.cross(nrm).normalized()
        secs.append([p + (nrm * cos(2 * pi * k / seg) + bi * sin(2 * pi * k / seg) * scale_y) * rad[i] for k in range(seg)])
    return loft(secs)


def prism(poly, h, y0=0.0):
    """Extrude a plan polygon [(x, z)...] from y0 up by h."""
    return loft([[(x, y0, z) for x, z in poly], [(x, y0 + h, z) for x, z in poly]])


def gable(w, l, h, eave=0.0, y0=0.0):
    """A gable roof prism: ridge along z, width w (+eaves), height h."""
    x = w / 2 + eave
    tri = lambda z: [(-x, y0, z), (x, y0, z), (0, y0 + h, z)]  # noqa: E731
    return loft([tri(-l / 2), tri(l / 2)])


def gable_end(x, zs, y0, top, t=0.14):
    """The wall under a gable: a slab t thick centred on x, from y0 up to the roof's underside top(z) at each z of zs."""
    V = [(x + s * t / 2, y, z) for z in zs for s, y in ((-1, y0), (1, y0), (1, max(top(z), y0 + 0.002)), (-1, max(top(z), y0 + 0.002)))]
    F = [(4 * i + a, 4 * i + b, 4 * i + b + 4, 4 * i + a + 4) for i in range(len(zs) - 1) for a, b in ((0, 1), (1, 2), (2, 3), (3, 0))]
    return V, F + [(3, 2, 1, 0), tuple(len(V) - 4 + k for k in range(4))]


def bush(A, rnd, c, r, n, cols, size=0.0):
    """A leafy bush in the ellipsoid (centre c, radii r): n leaves (folded lozenges, seen from both sides, size m long)
    on its shell around a dark inside; never a ball."""
    size = size or 0.68 * min(r)
    A.add(sphere(1.0, 6, 4), "#2f5528", M(*c, 0, 0, 0, *(0.48 * q for q in r)))
    for _ in range(n):
        d = [rnd.gauss(0, 1) for _ in range(3)]
        k = rnd.uniform(0.42, 0.95) / (sum(q * q for q in d) ** 0.5 or 1)
        s, yaw, up = size * rnd.uniform(0.75, 1.2), atan2(d[0], d[2]) + rnd.uniform(-0.9, 0.9), rnd.uniform(-0.35, 0.75)
        V = xf(([(0, 0, -0.3 * s), (0.28 * s, 0.10 * s, 0.15 * s), (0, 0, 0.7 * s), (-0.28 * s, 0.10 * s, 0.15 * s)], []),
               M(*(c[i] + d[i] * k * r[i] for i in range(3)), 0, yaw, 0) @ M(0, 0, 0, -up))[0]
        A.add((V, [(0, 1, 2, 3)]), col := rnd.choice(cols), flat=True)
        A.add(([(x, y - 0.002, z) for x, y, z in V], [(3, 2, 1, 0)]), col, flat=True)


def bloom(A, rnd, p, size, col, tint=0):
    """An open five-petalled flower, size m across, facing out at random (both sides)."""
    m = M(*p, rnd.uniform(-1.2, 1.2), rnd.uniform(0, 2 * pi), 0)
    V, F = [(0, 0, 0)], []
    for k in range(5):
        for t, r, y in ((-0.32, 0.36, 0.05), (0.0, 0.5, 0.12), (0.32, 0.36, 0.05)):
            V.append((sin(k * 1.257 + t * 1.6) * r * size, y * size, cos(k * 1.257 + t * 1.6) * r * size))
        F.append((0, 3 * k + 1, 3 * k + 2, 3 * k + 3))
    A.add((V, F), col, m, tint=tint, flat=True)
    A.add(([(x, y - 0.001, z) for x, y, z in V], [tuple(reversed(f)) for f in F]), col, m, tint=tint, flat=True)


def hip(w, l, h, y0=0.0):
    """A hip roof: rectangle base w x l, ridge shortened by w."""
    x, z, r = w / 2, l / 2, max(0.0, l / 2 - w / 2)
    V = [(-x, y0, -z), (x, y0, -z), (x, y0, z), (-x, y0, z), (0, y0 + h, -r), (0, y0 + h, r)]
    F = [(0, 1, 2, 3), (0, 4, 1), (2, 5, 3), (1, 4, 5, 2), (3, 5, 4, 0)]
    return V, F


def ico(r, sub=1):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    V = [tuple(CI @ v.co) for v in bm.verts]
    F = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V, F


def bevel(part, off, seg=1):
    """Bevel every edge of a part (soft edges that catch the light)."""
    V, F = part
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in V]
    for f in F:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=off, segments=seg, affect='EDGES', clamp_overlap=True)
    bm.verts.index_update()
    V2 = [tuple(v.co) for v in bm.verts]
    F2 = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V2, F2


def xf(part, m):
    V, F = part
    return [tuple(m @ Vector(v)) for v in V], F


def _signed_volume(V, F):
    s = 0.0
    for f in F:
        a = Vector(V[f[0]])
        for i in range(1, len(f) - 1):
            s += a.dot(Vector(V[f[i]]).cross(Vector(V[f[i + 1]])))
    return s


# --- trim sheet UV projection & GLTF resource packing --------------------------------------------------------------
def _project_trim_uvs(V, F, trim, tile=None, sheet=None):
    """Project per-face-corner glTF UVs onto a trim band from `vnkit_trim`.
    `trim` may be a band name (str) or a dict {band, sheet?, tile?, proj?: 'box'|'fit', clamp_u?: bool}."""
    if isinstance(trim, dict):
        band = trim["band"]
        sheet = trim.get("sheet", sheet)
        tile = trim.get("tile", tile)
        proj = trim.get("proj", "box")
        clamp_u = trim.get("clamp_u", False)
    else:
        band = trim
        proj = "box"
        clamp_u = False
    eff_sheet, band, binfo = resolve_band(band, sheet=sheet)
    tw, th = tile if tile is not None else binfo["tile_m"]
    tw = max(float(tw), 1e-4)
    th = max(float(th), 1e-4)
    sheet_w, _ = sheet_size(eff_sheet)
    fit = proj == "fit" or binfo["rect"][2] < sheet_w

    face_uvs = []
    for f in F:
        pts = [Vector(V[i]) for i in f]
        if len(pts) < 3:
            face_uvs.append([trim_uv(band, 0.5, 0.5, clamp_u=True, sheet=eff_sheet)] * len(pts))
            continue
        fn = Vector((0, 0, 0))
        for i in range(1, len(pts) - 1):
            fn += (pts[i] - pts[0]).cross(pts[i + 1] - pts[0])
        if fn.length < 1e-9:
            face_uvs.append([trim_uv(band, 0.5, 0.5, clamp_u=True, sheet=eff_sheet)] * len(pts))
            continue
        fn.normalize()

        if abs(fn.y) < 0.6:
            # Vertical / near-vertical wall face: T points right along wall, V points down from top
            u_ax = Vector((0, 1, 0)).cross(fn).normalized()
            v_ax = Vector((0, -1, 0))
        else:
            # Horizontal / sloped roof face: u along eave, v down slope
            hz = Vector((fn.x, 0, fn.z))
            if hz.length > 0.05:
                u_ax = Vector((0, 1, 0)).cross(hz).normalized()
                v_ax = fn.cross(u_ax).normalized()
            else:
                u_ax = Vector((1, 0, 0))
                v_ax = Vector((0, 0, 1))

        us = [p.dot(u_ax) for p in pts]
        vs = [p.dot(v_ax) for p in pts]
        u_min, u_max = min(us), max(us)
        v_min, v_max = min(vs), max(vs)
        u_span = max(u_max - u_min, 1e-4)
        v_span = max(v_max - v_min, 1e-4)

        if fit:
            face_uvs.append([trim_uv(band, (u - u_min) / u_span, (v - v_min) / v_span, clamp_u=True, sheet=eff_sheet) for u, v in zip(us, vs)])
        else:
            # Tile horizontally by physical width tw; map vertically across band height (fits 0..1 without vertical bleed)
            v_scale = v_span if v_span > th * 0.35 else th
            face_uvs.append([trim_uv(band, (u - u_min) / tw, (v - v_min) / v_scale, clamp_u=clamp_u, sheet=eff_sheet) for u, v in zip(us, vs)])
    return face_uvs


def trim_glb_resources(recs, tex_prefix="", embedded_images=None, extra_materials=None):
    """Inspect build records `recs`; if any primitive (or record) references a named material (e.g. 'arch_trim',
    'trim_heritage', 'trim_heritage_cutout', 'vertex_color'), remap its string material ref to compact integer
    indices and return {materials, textures, images, samplers} for `glb.write_glb`. Returns {} when no materials are used."""
    used_names = []
    for r in recs:
        for pr in r.get("primitives", ()):
            m = pr.get("material")
            if isinstance(m, str) and m not in used_names:
                used_names.append(m)
        m0 = r.get("material")
        if isinstance(m0, str) and m0 not in used_names:
            used_names.append(m0)
    if not used_names:
        return {}

    used_sheets = [s for s in ALL_SHEETS if any(material_sheet(nm) == s for nm in used_names)]
    defs = trim_material_defs(tex_prefix=tex_prefix, embedded_images=embedded_images, sheets=used_sheets or ("arch_trim",))
    mat_bank = dict(defs["materials"])
    mat_bank.setdefault("vertex_color", {
        "name": "vertex_color",
        "pbrMetallicRoughness": {"metallicFactor": 0.0, "roughnessFactor": 0.8},
    })
    if extra_materials:
        mat_bank.update(extra_materials)

    materials = []
    name_to_idx = {}
    need_tex = False
    for nm in used_names:
        if nm not in mat_bank:
            raise KeyError(f"vnkit_lib: unknown material {nm!r}")
        mdef = mat_bank[nm]
        if "Texture" in repr(mdef) or "normalTexture" in mdef or "occlusionTexture" in mdef:
            need_tex = True
        name_to_idx[nm] = len(materials)
        materials.append(mdef)

    for r in recs:
        for pr in r.get("primitives", ()):
            if isinstance(pr.get("material"), str):
                pr["material"] = name_to_idx[pr["material"]]
        if isinstance(r.get("material"), str):
            r["material"] = name_to_idx[r["material"]]

    out = {"materials": materials}
    if need_tex:
        out["textures"] = defs["textures"]
        out["images"] = defs["images"]
        out["samplers"] = defs["samplers"]
    return out


# --- an asset ------------------------------------------------------------------------------------------------------
# plants (the catalog's flora: tools/... catalog_entities TAXONOMY) carry GLB _WIND = (bend, flutter) uint8 per vertex
# for the game's wind (assets.js windPatch): bend = how far the vertex follows the sway (0 at the ground, 1 at the top
# of a tall tree; x0.6 m at full strength), flutter = leaf-card tips (set by the part, 0 for trunks)
PLANT = re.compile(r"^(tree_|palm_|bamboo_|banyan_|blossom_tree|mangrove_|cay_|forest_|plantation_|crop_|rice_|tea_bush|"
                   r"coffee_|rubber_tree|sugarcane|banana_|seagrass|water_hyacinth|cover_)")


def _barks():
    from foliage_atlas import BARK_UV  # a vertex with one of these is wood
    return {tuple(q) for q in BARK_UV.values()}


def _white_uv():
    from foliage_atlas import WHITE_UV
    return WHITE_UV


class Asset:
    LAMP_MAT = {"glass_lamp": 1, "lens_red": 2, "lens_amber": 3, "beacon": 4}

    def __init__(self, name, pack, ground=True, ao_r=None, note="", wear=0.0, pbr=False):
        """wear (culture3d): 0..1 baked grime: dust toward the ground, blotchy dirt (value noise ~0.35 m), a touch of
        roughness; tinted parts get it too, so every instance paint looks used. pbr: export _RM even if all matte."""
        self.name, self.pack, self.ground, self.ao_r, self.note = name, pack, ground, ao_r, note
        self.wear, self.pbr = wear, pbr
        self.V, self.F, self.fc, self.ft, self.ff = [], [], [], [], []
        self.UV, self.FL, self.NN, self.has_uv = [], [], [], False
        self.fuv, self.fmat, self.flamp, self.has_trim = [], [], [], False

    def add(self, part, col, m=None, tint=0, flat=False, bev=0.0, uv=None, flutter=None, nrm=None,
            trim=None, mat=None, tile=None, sheet=None, lamp=None, rough=None, metal=None):
        """uv / flutter / nrm (leaf cards, vnkit_c_foliage.py): per vertex of the part (after m), the atlas UV
        (foliage_atlas.py; parts without one point at its white cell), the flutter weight 0..1 and a shading normal
        (else the corner normal).
        trim / sheet / mat / tile (Wave 3 & Đợt 1 Multi-Trim Sheet): `trim` projects per-face-corner UVs onto a band
        in `vnkit_trim` (str or dict); `sheet` selects 'heritage'|'indochine'|'modern'|'highland'|'arch_trim'."""
        if bev:
            part = bevel(part, bev)
        V, F = xf(part, m) if m is not None else part
        if _signed_volume(V, F) < 0:  # inside out (or mirrored by a negative scale): flip
            F = [tuple(reversed(f)) for f in F]
        o = len(self.V)
        self.V.extend(V)
        n = len(V)
        self.has_uv = self.has_uv or uv is not None or trim is not None
        self.UV.extend(uv if (uv is not None and len(uv) == n) else [None] * n)
        self.FL.extend(flutter or [0.0] * n)
        self.NN.extend(nrm or [None] * n)

        binfo = None
        if trim is not None:
            self.has_trim = True
            self.pbr = True
            band = trim["band"] if isinstance(trim, dict) else trim
            eff_sheet = trim.get("sheet", sheet) if isinstance(trim, dict) else sheet
            eff_sheet, band, binfo = resolve_band(band, sheet=eff_sheet)
            if mat is None:
                mat = binfo["mat"]
            fuvs = _project_trim_uvs(V, F, trim, tile=tile, sheet=eff_sheet)
        elif uv is not None and len(uv) == len(F) and F and isinstance(uv[0], (list, tuple)) and len(uv[0]) == len(F[0]):
            self.has_trim = True
            fuvs = [list(fu) for fu in uv]
        else:
            fuvs = [None] * len(F)

        if mat is not None:
            self.pbr = True

        lamp_code = int(lamp) if lamp is not None else self.LAMP_MAT.get(col, 0)

        if col in MAT:
            col, m_rough, m_metal = MAT[col]
            self.pbr = True
            rough = m_rough if rough is None else rough
            metal = m_metal if metal is None else metal
        elif binfo is not None:
            if rough is None:
                rough = binfo["roughness"]
            if metal is None:
                metal = binfo["metalness"]
        else:
            if rough is not None or metal is not None:
                self.pbr = True
            rough = RM0[0] if rough is None else rough
            metal = RM0[1] if metal is None else metal
        c = hexc(col) + (float(rough), float(metal))
        for fi, f in enumerate(F):
            self.F.append(tuple(i + o for i in f))
            self.fc.append(c)
            self.ft.append(tint)
            self.ff.append(flat)
            self.fuv.append(fuvs[fi])
            self.fmat.append(mat)
            self.flamp.append(lamp_code)
        return self

    def add_trim(self, part, col, trim, m=None, tint=0, flat=False, bev=0.0, mat=None, tile=None, sheet=None):
        """Convenience wrapper for Asset.add(..., trim=trim, sheet=sheet) for Architectural Trim Sheet geometry."""
        return self.add(part, col, m=m, tint=tint, flat=flat, bev=bev, trim=trim, mat=mat, tile=tile, sheet=sheet)

    def build(self, collection):
        """Make the Blender object (normals sharp by angle, AO baked into the 'Col' corner colours); returns the
        export record {name, loops: [(pos, normal, rgba)...], tris: [(i, j, k)...]} in three space."""
        for L, v in ((self.UV, None), (self.FL, 0.0), (self.NN, None)):  # (parts grafted in without add())
            L.extend([v] * (len(self.V) - len(L)))
        self.fuv.extend([None] * (len(self.F) - len(self.fuv)))
        self.fmat.extend([None] * (len(self.F) - len(self.fmat)))
        self.flamp.extend([0] * (len(self.F) - len(self.flamp)))

        me = bpy.data.meshes.new(self.name)
        me.from_pydata([tuple(C @ Vector(v)) for v in self.V], [], self.F)
        me.validate(clean_customdata=False)
        if len(me.polygons) != len(self.F):
            raise SystemExit(f"{self.name}: degenerate faces ({len(self.F)} -> {len(me.polygons)})")
        me.polygons.foreach_set("use_smooth", [not f for f in self.ff])
        me.set_sharp_from_angle(angle=math.radians(46))
        ob = bpy.data.objects.new(self.name, me)
        collection.objects.link(ob)

        # AO: cosine-weighted rays from each corner, against the model (+ the ground plane when it stands on it)
        lo = [min(v[i] for v in self.V) for i in range(3)]
        hi = [max(v[i] for v in self.V) for i in range(3)]
        size = max(hi[i] - lo[i] for i in range(3))
        R = self.ao_r or max(0.25, min(4.0, size * 0.3))
        polys = [list(f) for f in self.F]
        verts = [Vector(v) for v in self.V]
        if self.ground:
            g = size * 2 + 5
            o = len(verts)
            verts += [Vector((-g, 0, -g)), Vector((g, 0, -g)), Vector((g, 0, g)), Vector((-g, 0, g))]
            polys.append([o, o + 3, o + 2, o + 1])
        bvh = BVHTree.FromPolygons(verts, polys, epsilon=0.0)
        dirs = []
        for k in range(20):  # a fixed spiral of cosine-weighted directions around +z
            u, a = (k + 0.5) / 20, k * 2.39996
            r = math.sqrt(u)
            dirs.append(Vector((r * cos(a), r * sin(a), math.sqrt(1 - u))))
        nrm = [CI.to_3x3() @ Vector(n.vector) for n in me.corner_normals]
        cache, loops, rms, lamps, corner, loop_uvs = {}, [], [], [], [], []
        col_attr = me.color_attributes.new("Col", 'FLOAT_COLOR', 'CORNER')
        self.pbr = self.pbr or any(tuple(c[3:]) != RM0 for c in self.fc)  # (grafted parts carry their material too)
        rm_attr = me.color_attributes.new("RM", 'FLOAT_COLOR', 'CORNER') if self.pbr else None
        uv_layer = me.uv_layers.new(name="UVMap") if self.has_uv else None
        default_uv = (0.5, 0.5) if self.has_trim else _white_uv()
        seed, barks = sum(map(ord, self.name)), _barks()
        DUST = (0.52, 0.45, 0.36)

        for p in me.polygons:
            base, tint = self.fc[p.index], self.ft[p.index]
            fuv = self.fuv[p.index]
            flamp = self.flamp[p.index]
            for local_i, li in enumerate(p.loop_indices):
                vi = me.loops[li].vertex_index
                n = Vector(self.NN[vi]).normalized() if self.NN[vi] is not None else nrm[li].normalized()
                key = (vi, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                ao = cache.get(key)
                if ao is None:
                    pos = Vector(self.V[vi])
                    t = n.orthogonal().normalized()
                    b = n.cross(t)
                    occ = 0.0
                    for d in dirs:
                        w = t * d.x + b * d.y + n * d.z
                        hit = bvh.ray_cast(pos + n * 0.004 + w * 0.002, w, R)
                        if hit[0] is not None:
                            occ += 1.0 - (hit[3] / R) * 0.6
                    wood = self.has_uv and self.UV[vi] is not None and tuple(self.UV[vi]) in barks  # (a crown's leaves darken the boughs to half, the bole not at all: a ring at the fork, the sun's own shade on top)
                    ao = cache[key] = 1.0 - (0.25 if wood else 0.62) * occ / len(dirs)
                rgb, rough, metal = list(base[:3]), base[3], base[4]
                if self.wear:
                    x, y, z = self.V[vi]
                    blot = _noise3(x / 0.35, y / 0.35, z / 0.35, seed)
                    low = max(0.0, 1.0 - y / 0.7)  # road dust on the lower 0.7 m
                    g = self.wear * min(1.0, 0.55 * low + 0.45 * max(0.0, blot - 0.45) / 0.55 + 0.35 * (1 - ao))
                    rgb = [c * (1 - 0.55 * g) + d * 0.55 * g * (0.6 if tint else 1.0) for c, d in zip(rgb, DUST)]
                    rough, metal = min(1.0, rough + 0.4 * g), metal * (1 - 0.5 * g)
                rgba = (rgb[0] * ao, rgb[1] * ao, rgb[2] * ao, tint / 2)
                col_attr.data[li].color = rgba
                if rm_attr:
                    rm_attr.data[li].color = (rough, metal, 0.0, 1.0)
                    rms.append((rough, metal))
                if self.has_uv:
                    uv_val = fuv[local_i] if fuv is not None else (self.UV[vi] or default_uv)
                    loop_uvs.append(uv_val)
                    uv_layer.data[li].uv = (uv_val[0], 1.0 - uv_val[1])  # Blender UV v=0 is bottom
                loops.append((tuple(self.V[vi]), tuple(n), rgba))
                lamps.append(flamp)
                corner.append(vi)

        me.color_attributes.active_color = col_attr
        print(f"  {self.name}: {len(self.V)} verts, AO {min(cache.values()):.2f}..{max(cache.values()):.2f}")
        me.calc_loop_triangles()
        tris = [tuple(t.loops) for t in me.loop_triangles]

        attrs = {}
        if rms:
            attrs["_RM"] = {"componentType": 5121, "normalized": True, "type": "VEC2", "values": rms}
        if any(lamps):
            attrs["_LAMP"] = {"componentType": 5121, "normalized": True, "type": "SCALAR", "values": [(c / 4.0,) for c in lamps]}
        if self.has_uv:
            if self.has_trim:
                # Trim sheet UVs may tile horizontally > 1.0 -> FLOAT VEC2
                attrs["TEXCOORD_0"] = {"componentType": 5126, "normalized": False, "type": "VEC2", "values": loop_uvs}
            else:
                attrs["TEXCOORD_0"] = {"componentType": 5123, "normalized": True, "type": "VEC2", "values": loop_uvs}

        if self.has_trim:
            # Compute Lengyel tangent-space vectors (VEC4, 8 bits: the game stores them so) for crisp normal mapping
            tan_s = {}
            tan_t = {}
            for l0, l1, l2 in tris:
                p0, p1, p2 = Vector(loops[l0][0]), Vector(loops[l1][0]), Vector(loops[l2][0])
                u0, u1, u2 = loop_uvs[l0], loop_uvs[l1], loop_uvs[l2]
                dp1, dp2 = p1 - p0, p2 - p0
                du1, dv1 = u1[0] - u0[0], u1[1] - u0[1]
                du2, dv2 = u2[0] - u0[0], u2[1] - u0[1]
                det = du1 * dv2 - du2 * dv1
                if abs(det) < 1e-12:
                    continue
                r = 1.0 / det
                sd = (dp1 * dv2 - dp2 * dv1) * r
                td = (dp2 * du1 - dp1 * du2) * r
                for li in (l0, l1, l2):
                    nn = loops[li][1]
                    k = (corner[li], round(nn[0], 2), round(nn[1], 2), round(nn[2], 2))
                    tan_s[k] = tan_s.get(k, Vector((0, 0, 0))) + sd
                    tan_t[k] = tan_t.get(k, Vector((0, 0, 0))) + td
            tangents = []
            for li in range(len(loops)):
                nn = Vector(loops[li][1])
                k = (corner[li], round(nn.x, 2), round(nn.y, 2), round(nn.z, 2))
                sd = tan_s.get(k)
                if sd is None or sd.length < 1e-9:
                    t_orth = nn.orthogonal().normalized()
                    tangents.append((t_orth.x, t_orth.y, t_orth.z, 1.0))
                else:
                    t_orth = sd - nn * nn.dot(sd)
                    if t_orth.length < 1e-9:
                        t_orth = nn.orthogonal()
                    t_orth.normalize()
                    td = tan_t[k]
                    w = -1.0 if nn.cross(sd).dot(td) < 0.0 else 1.0
                    tangents.append((t_orth.x, t_orth.y, t_orth.z, w))
            attrs["TANGENT"] = {"componentType": 5120, "normalized": True, "type": "VEC4", "values": tangents}

        if PLANT.match(self.name):
            H = max(hi[1], 0.3)
            amp = min(1.0, 0.15 + H / 25)
            attrs["_WIND"] = {"componentType": 5121, "normalized": True, "type": "VEC2",
                              "values": [(min(1.0, max(0.0, self.V[vi][1] / H)) ** 2 * amp, self.FL[vi]) for vi in corner]}

        # Multi-material primitives when any face specifies a material slot
        has_mats = any(m is not None for m in self.fmat)
        primitives = None
        if has_mats:
            by_mat = {}
            mat_order = []
            for lt in me.loop_triangles:
                m_slot = self.fmat[lt.polygon_index] or "vertex_color"
                if m_slot not in by_mat:
                    by_mat[m_slot] = []
                    mat_order.append(m_slot)
                by_mat[m_slot].append(tuple(lt.loops))
            primitives = [{"tris": by_mat[m_slot], "material": m_slot} for m_slot in mat_order]

        rec = {"name": self.name, "pack": self.pack, "loops": loops, "tris": tris, "note": self.note, "rm": rms or None,
               **({"attrs": attrs} if attrs else {}),
               **({"primitives": primitives} if primitives else {}),
               "size": [round(hi[i] - lo[i], 2) for i in range(3)], "min": [round(x, 3) for x in lo],
               "reach": round(max((math.hypot(v[0], v[2]) for v in self.V), default=0) + 0.005, 2),  # m from its origin on the ground to its farthest point
               "tint": sorted({t for t in self.ft if t})}
        return rec
