"""Procedural & Blender-baked textures for the people (no photographs, no scans, no third-party images):

    uv run --with pillow --with numpy python tools/blender/chars_tex.py        # -> web/assets/game/chars/tex/
    blender -b --factory-startup --python-exit-code 1 -P tools/blender/chars_tex.py

* skin_{tier}.webp      MakeHuman's body UV layout: rgb = albedo detail + subtle anatomical AO (around 1/1.18 of vertex
                        colour: pores, brow hairs, lip lines, creases), a = roughness.
* skinn_{tier}.webp     tangent-space normal map (+Y up, OpenGL) baked from a Multires-sculpted MakeHuman body + fine
                        pores, lip lines, knuckle/collar/joint creases (1024x1024).
* fabric_{tier}.webp    4 x 2 tiles (humans.FABRICS order: cotton, silk, denim, khaki, hivis, plastic, weave, leather):
                        rgb = albedo multiplier + baked swatch AO, a = roughness (2048x1024, 512 px/tile).
* fabricn_{tier}.webp   tangent-space normal maps (+Y up) baked from sculpted fabric weaves & grain (2048x1024).
* cloth_{tier}.webp     MakeHuman body UV macro-garment AO baked from Blender Cloth sim + Multires fold sculpt (1024x1024).
* clothn_{tier}.webp    MakeHuman body UV macro-garment tangent-space normal map (+Y up) baked from Cloth + Multires (1024x1024).
* hair_{tier}.webp      strand atlas for hair cards (4 strand columns): rgb = shade along/across strands, a = coverage (512x512).
* face_f.webp / facen_f.webp  face tier ("f", real quality, near camera): head UVs of humans.Dresser.face():
                        1024x1024 albedo+roughness & 1024x1024 Blender Multires-baked tangent-space normal map (+Y up).
Tiers: "m" (desktop), and "f" (faces, loaded on demand); tex/lod.json lists files, sizes and bytes.
Deterministic (fixed seeds).
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "web", "assets", "game", "chars", "tex")
FABRICS = [
    "cotton", "silk", "denim", "khaki", "hivis", "plastic", "weave", "leather",
    "raw_silk", "brocade", "linen", "raincoat", "satin", "burlap", "wool", "canvas",
]
FACE_VARIANTS = {
    "young_m_clean": dict(gender=1.0, age=0.36, muscle=0.52, weight=0.45, height=0.54),
    "young_m_sharp": dict(gender=1.0, age=0.42, muscle=0.80, weight=0.50, height=0.64),
    "mid_m_weathered": dict(gender=1.0, age=0.72, muscle=0.50, weight=0.64, height=0.46),
    "mid_m_mustache": dict(gender=1.0, age=0.76, muscle=0.52, weight=0.66, height=0.46),
    "elder_m": dict(gender=1.0, age=0.90, muscle=0.32, weight=0.42, height=0.44),
    "young_f_soft": dict(gender=0.0, age=0.34, muscle=0.38, weight=0.42, height=0.55),
    "young_f_makeup": dict(gender=0.0, age=0.38, muscle=0.48, weight=0.45, height=0.60),
    "mid_f_warm": dict(gender=0.0, age=0.74, muscle=0.42, weight=0.58, height=0.50),
    "elder_f": dict(gender=0.0, age=0.90, muscle=0.34, weight=0.44, height=0.48),
    "child": dict(gender=0.5, age=0.17, muscle=0.50, weight=0.45, height=0.60),
}
FACE_STYLE = {
    "young_m_clean": dict(tone=(1.00, 0.985, 0.97), brow=0.50, lash=0.58, lip=(0.012, -0.026, -0.026), jaw=0.020, mustache=0.0, wing=0.0, age_k=0.0),
    "young_m_sharp": dict(tone=(0.985, 0.965, 0.94), brow=0.55, lash=0.62, lip=(0.010, -0.030, -0.030), jaw=0.045, mustache=0.0, wing=0.0, age_k=0.08),
    "mid_m_weathered": dict(tone=(0.955, 0.935, 0.905), brow=0.52, lash=0.60, lip=(0.008, -0.032, -0.032), jaw=0.060, mustache=0.0, wing=0.0, age_k=0.90),
    "mid_m_mustache": dict(tone=(0.960, 0.942, 0.915), brow=0.54, lash=0.60, lip=(0.008, -0.032, -0.032), jaw=0.065, mustache=0.54, wing=0.0, age_k=0.95),
    "elder_m": dict(tone=(0.945, 0.928, 0.902), brow=0.34, lash=0.52, lip=(0.004, -0.028, -0.028), jaw=0.040, mustache=0.18, wing=0.0, age_k=1.35),
    "young_f_soft": dict(tone=(1.015, 0.995, 0.985), brow=0.42, lash=0.64, lip=(0.048, -0.022, -0.018), jaw=0.0, mustache=0.0, wing=0.10, age_k=0.0),
    "young_f_makeup": dict(tone=(1.018, 0.992, 0.980), brow=0.48, lash=0.72, lip=(0.115, -0.048, -0.045), jaw=0.0, mustache=0.0, wing=0.36, age_k=0.0),
    "mid_f_warm": dict(tone=(0.980, 0.962, 0.940), brow=0.44, lash=0.64, lip=(0.045, -0.025, -0.022), jaw=0.0, mustache=0.0, wing=0.08, age_k=0.82),
    "elder_f": dict(tone=(0.960, 0.942, 0.920), brow=0.30, lash=0.52, lip=(0.020, -0.026, -0.024), jaw=0.0, mustache=0.0, wing=0.0, age_k=1.30),
    "child": dict(tone=(1.015, 0.995, 0.980), brow=0.38, lash=0.60, lip=(0.040, -0.018, -0.015), jaw=0.0, mustache=0.0, wing=0.0, age_k=0.0),
}
BLENDER = shutil.which("blender") or ("/opt/homebrew/bin/blender" if os.path.exists("/opt/homebrew/bin/blender") else None)


def noise(n, cells, seed):
    """Tileable value noise in 0..1 (bicubic-smoothed lattice)."""
    r = np.random.default_rng(seed).random((cells, cells))
    x = np.arange(n) * cells / n
    i0 = np.floor(x).astype(int)
    t = x - i0
    t = t * t * (3 - 2 * t)
    i1 = (i0 + 1) % cells
    a = r[i0][:, i0] * (1 - t)[None, :] + r[i0][:, i1] * t[None, :]
    b = r[i1][:, i0] * (1 - t)[None, :] + r[i1][:, i1] * t[None, :]
    return a * (1 - t)[:, None] + b * t[:, None]


def fbm(n, base, octaves, seed):
    out, amp, tot = np.zeros((n, n)), 1.0, 0.0
    for o in range(octaves):
        out += amp * noise(n, base * 2 ** o, seed + o)
        tot += amp
        amp *= 0.5
    return out / tot


def normal_from(h, strength):
    """Tangent-space normal (+Y up in GLB UV space, matching chars.js pnorm)."""
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nz = 1.0 / np.sqrt(gx * gx + gy * gy + 1.0)
    return np.stack([-gx * nz, gy * nz, nz], -1) * 0.5 + 0.5


def combine_normals(n1, n2, w1=1.0, w2=1.0):
    """Reoriented normal map blending in 0..1 space."""
    a = (n1 * 2.0 - 1.0) * np.array([w1, w1, 1.0])
    b = (n2 * 2.0 - 1.0) * np.array([w2, w2, 1.0])
    v = np.stack([a[..., 0] + b[..., 0], a[..., 1] + b[..., 1], np.maximum(0.1, a[..., 2] * b[..., 2])], -1)
    v /= np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
    return (v * 0.5 + 0.5).clip(0.0, 1.0)


def save(img, name, q=78):
    path = os.path.join(OUT, name)
    arr = np.clip(img * 255.0 + 0.5, 0, 255).astype(np.uint8)
    try:
        from PIL import Image
        Image.fromarray(arr).save(path, "WEBP", quality=q, method=6)
    except ImportError:
        import bpy
        h, w, ch = arr.shape
        bimg = bpy.data.images.new(name, w, h, alpha=(ch == 4))
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[..., :ch] = arr[::-1] / 255.0
        bimg.pixels.foreach_set(rgba.ravel())
        sc = bpy.context.scene
        sc.render.image_settings.file_format = "WEBP"
        sc.render.image_settings.color_mode = "RGBA" if ch == 4 else "RGB"
        sc.render.image_settings.quality = q
        bimg.save_render(path, scene=sc)
        bpy.data.images.remove(bimg)
    return os.path.getsize(path)


def dots(n, count, rmin, rmax, seed, mask=None):
    """Small soft dots (pores, freckles); mask (n x n 0..1) thins them."""
    r = np.random.default_rng(seed)
    out = np.zeros((n, n))
    yy, xx = np.mgrid[-5:6, -5:6]
    for _ in range(count):
        x, y = r.integers(0, n, 2)
        if mask is not None and r.random() > mask[y, x]:
            continue
        rad = r.uniform(rmin, rmax)
        k = np.exp(-(xx ** 2 + yy ** 2) / (2 * rad * rad))
        ys, xs = (y + yy) % n, (x + xx) % n
        out[ys, xs] = np.maximum(out[ys, xs], k)
    return out


# --- Blender Cycles Multires/Cloth bakes -----------------------------------------------------------------------------
def _blender_bake_all(out_npz):
    """Inside Blender 5.3: build Multires-sculpted body, face, cloth-simmed garments & fabric swatches,
    and bake real tangent-space +Y up Normal Maps and AO Maps via Cycles."""
    import bpy
    import bmesh
    from mathutils import Vector
    import humans as HU

    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 16
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.use_denoising = False
    sc.render.bake.use_pass_direct = False
    sc.render.bake.use_pass_indirect = False
    sc.render.bake.margin = 16
    sc.render.bake.margin_type = "EXTEND"
    sc.render.bake.normal_space = "TANGENT"
    sc.render.bake.normal_r = "POS_X"
    sc.render.bake.normal_g = "POS_Y"
    sc.render.bake.normal_b = "POS_Z"
    sc.world = bpy.data.worlds.new("BakeWorld")
    sc.world.light_settings.ao_factor = 1.0
    sc.world.light_settings.distance = 0.25

    def make_mesh_obj(name, V, F, FUV, flip_v=True):
        me = bpy.data.meshes.new(name)
        me.from_pydata([(float(x), float(-z), float(y)) for x, y, z in V], [], [tuple(int(i) for i in f) for f in F])
        me.validate(clean_customdata=False)
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        uvl = me.uv_layers.new(name="UVMap")
        uv_flat = []
        for fu in FUV:
            for u, v in fu:
                uv_flat.extend((float(u), float(1.0 - v if flip_v else v)))
        uvl.data.foreach_set("uv", np.array(uv_flat, dtype=np.float32))
        ob = bpy.data.objects.new(name, me)
        sc.collection.objects.link(ob)
        return ob

    def bake_tex(low_ob, high_ob, kind, res, cage_extrusion=0.025, max_ray=0.05):
        img = bpy.data.images.new(f"bake_{low_ob.name}_{kind}", res, res, alpha=False, float_buffer=True)
        if kind == "NORMAL":
            img.colorspace_settings.name = "Non-Color"
        mat = bpy.data.materials.new(f"mat_{low_ob.name}_{kind}")
        if not mat.use_nodes:
            mat.use_nodes = True
        nt = mat.node_tree
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        nt.nodes.active = tex
        low_ob.data.materials.clear()
        low_ob.data.materials.append(mat)
        for o in sc.collection.objects:
            o.select_set(False)
            o.hide_render = o not in (low_ob, high_ob)
        low_ob.hide_render = False
        bpy.context.view_layer.objects.active = low_ob
        low_ob.select_set(True)
        use_s2a = high_ob is not None and high_ob is not low_ob
        if use_s2a:
            high_ob.hide_render = False
            high_ob.select_set(True)
        sc.render.bake.use_selected_to_active = use_s2a
        sc.render.bake.cage_extrusion = cage_extrusion
        sc.render.bake.max_ray_distance = max_ray
        sc.render.bake.use_clear = True
        res_op = bpy.ops.object.bake(type=kind, normal_space="TANGENT", use_clear=True)
        assert "FINISHED" in res_op, f"bake failed for {low_ob.name} {kind}: {res_op}"
        buf = np.empty(res * res * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        arr = buf.reshape(res, res, 4)[..., :3].copy()
        # Flip vertically if flip_v=True was used so row 0 corresponds to v_mh = 0 (matching chars_tex.py numpy layout)
        arr = arr[::-1]
        if kind == "NORMAL":
            bg = arr[..., 2] < 0.25
            arr[bg] = (0.5, 0.5, 1.0)
        elif kind == "AO":
            bg = (arr[..., 0] + arr[..., 1] + arr[..., 2]) < 0.01
            arr[bg] = (1.0, 1.0, 1.0)
        bpy.data.images.remove(img)
        bpy.data.materials.remove(mat)
        return arr

    # 1. Body Skin + Face Sculpted Multires Bake (1024x1024)
    B = HU.base()
    SK = HU.skeleton()
    V = SK["V"]
    D = HU.Dresser(V)
    body_low = make_mesh_obj("BodyLow", V, B.body_faces, [B.fuv[tuple(int(i) for i in f)] for f in B.body_faces], flip_v=True)

    # High-res Multires body with anatomical sculpt detail (skin folds, lip ridges, brow arch, knuckle & joint creases)
    body_high = body_low.copy()
    body_high.data = body_low.data.copy()
    body_high.name = "BodyHigh"
    sc.collection.objects.link(body_high)
    mr = body_high.modifiers.new("Multires", "MULTIRES")
    bpy.context.view_layer.objects.active = body_high
    for _ in range(2):
        bpy.ops.object.multires_subdivide(modifier=mr.name, mode="CATMULL_CLARK")
    bpy.ops.object.modifier_apply(modifier=mr.name)

    # Apply anatomical relief onto high-res body mesh (in Blender axes: X right, Y -back/front, Z up)
    me_h = body_high.data
    n_h = len(me_h.vertices)
    co = np.empty(n_h * 3, dtype=np.float32)
    vn = np.empty(n_h * 3, dtype=np.float32)
    me_h.vertices.foreach_get("co", co)
    me_h.vertex_normals.foreach_get("vector", vn)
    co = co.reshape(-1, 3)
    vn = vn.reshape(-1, 3)
    # Three-space coordinates: (x, y, z) = (co.x, co.z, -co.y)
    tx, ty, tz = co[:, 0], co[:, 2], -co[:, 1]
    eye_y = float(V[B.eye_obj[1], 1].mean())
    neck_y = float(D.y["neck"])
    elbow_y = float(D.y["elbow"])
    knee_y = float(D.y["knee"])
    wrist_y = float(D.y["wrist"])

    # Sculpted anatomical ridges & creases (clean smooth relief, no rough grid pitting):
    # - Brow ridge & arch relief, lip vermilion ridge & gentle vertical lip furrows, lid crease, joint creases
    lip_mask = np.exp(-((ty - (eye_y - 0.056)) / 0.012) ** 2 - (tx / 0.028) ** 2) * (tz > 0.04)
    lip_lines = np.sin(tx * 380.0) * 0.00038 * lip_mask
    brow_mask = np.exp(-((ty - (eye_y + 0.028)) / 0.011) ** 2 - ((np.abs(tx) - 0.032) / 0.022) ** 2) * (tz > 0.04)
    brow_hairs = np.sin(tx * 420.0 + ty * 160.0) * 0.00025 * brow_mask
    lid_mask = np.exp(-((ty - (eye_y + 0.006)) / 0.006) ** 2 - ((np.abs(tx) - 0.031) / 0.016) ** 2) * (tz > 0.05)
    lid_crease = -0.00075 * lid_mask
    knuckle = np.exp(-((ty - (wrist_y - 0.055)) / 0.015) ** 2) * (np.abs(tx) > 0.22) * (np.sin(tz * 220.0) * 0.0005)
    elbow_crease = np.exp(-((ty - elbow_y) / 0.03) ** 2) * (np.abs(tx) > 0.18) * np.sin(ty * 180.0) * 0.00045
    knee_crease = np.exp(-((ty - knee_y) / 0.035) ** 2) * (tz < 0.02) * np.sin(ty * 170.0) * 0.0005
    disp = lip_lines + brow_hairs + lid_crease + knuckle + elbow_crease + knee_crease
    co_new = co + vn * disp[:, None]
    me_h.vertices.foreach_set("co", co_new.ravel())
    me_h.update()

    skin_n_bake = bake_tex(body_low, body_high, "NORMAL", 1024, cage_extrusion=0.012, max_ray=0.025)
    skin_ao_bake = bake_tex(body_low, body_high, "AO", 1024, cage_extrusion=0.012, max_ray=0.025)

    # 2. Face Tier Sculpted Multires Bakes (10 distinct 1024x1024 sets across ages/genders/builds)
    face_bakes = {}
    for fset, macro in FACE_VARIANTS.items():
        V_f, _ = HU.fit(dict(HU.REF, **macro))
        D_f = HU.Dresser(V_f)
        face_piece = D_f.face()[0]
        # Skip back-of-head u=0..1 wraparound triangles when baking so they never streak horizontally across the forehead UV
        clean_f, clean_fu = [], []
        for f, fu in zip(face_piece.F, face_piece.FU):
            us = [uv[0] for uv in fu]
            if max(us) - min(us) <= 0.45:
                clean_f.append(f)
                clean_fu.append(fu)
        face_low = make_mesh_obj(f"FaceLow_{fset}", face_piece.V, clean_f, clean_fu, flip_v=True)
        face_high = face_low.copy()
        face_high.data = face_low.data.copy()
        face_high.name = f"FaceHigh_{fset}"
        sc.collection.objects.link(face_high)
        fmr = face_high.modifiers.new("Multires", "MULTIRES")
        bpy.context.view_layer.objects.active = face_high
        for _ in range(2):
            bpy.ops.object.multires_subdivide(modifier=fmr.name, mode="CATMULL_CLARK")
        bpy.ops.object.modifier_apply(modifier=fmr.name)

        fme = face_high.data
        fn = len(fme.vertices)
        fco = np.empty(fn * 3, dtype=np.float32)
        fvn = np.empty(fn * 3, dtype=np.float32)
        fme.vertices.foreach_get("co", fco)
        fme.vertex_normals.foreach_get("vector", fvn)
        fco = fco.reshape(-1, 3)
        fvn = fvn.reshape(-1, 3)
        ftx, fty, ftz = fco[:, 0], fco[:, 2], -fco[:, 1]
        eye_y_f = float(V_f[B.eye_obj[1], 1].mean())
        is_male = macro["gender"] > 0.5
        age = macro["age"]
        age_amp = 1.45 if age >= 0.85 else (1.05 if age >= 0.65 else 0.0)
        f_lip = np.exp(-((fty - (eye_y_f - 0.056)) / 0.011) ** 2 - (ftx / 0.026) ** 2) * (ftz > 0.04)
        f_lip_seam = np.exp(-((fty - (eye_y_f - 0.055)) / 0.0032) ** 2 - (ftx / 0.022) ** 2) * (ftz > 0.04)
        f_brow = np.exp(-((fty - (eye_y_f + 0.028)) / 0.009) ** 2 - ((np.abs(ftx) - 0.032) / 0.020) ** 2) * (ftz > 0.04)
        f_lid = np.exp(-((fty - (eye_y_f + 0.007)) / 0.0045) ** 2 - ((np.abs(ftx) - 0.031) / 0.016) ** 2) * (ftz > 0.05)
        f_disp = (
            np.sin(ftx * 400.0) * (0.00032 if is_male else 0.00036) * f_lip
            - 0.00042 * f_lip_seam
            + np.sin(ftx * 460.0 + fty * 180.0) * (0.00042 if is_male else 0.00030) * f_brow
            - 0.00095 * f_lid
        )
        if is_male:
            # Defined brow ridge overhang & cheekbone sculpting
            f_ridge = np.exp(-((fty - (eye_y_f + 0.025)) / 0.012) ** 2 - (ftx / 0.045) ** 2) * (ftz > 0.05)
            f_disp += (0.00090 if fset in ("young_m_sharp", "mid_m_mustache") else 0.00068) * f_ridge
        if age_amp > 0:
            # Nasolabial fold, forehead furrows, crow's feet, under-eye creases
            naso = np.exp(-((np.abs(ftx) - (0.022 + 0.014 * np.clip((eye_y_f - 0.02 - fty) / 0.05, 0, 1))) / 0.006) ** 2
                          - ((fty - (eye_y_f - 0.040)) / 0.024) ** 2) * (ftz > 0.045)
            fh_w = np.exp(-((fty - (eye_y_f + 0.058)) / 0.016) ** 2 - (ftx / 0.044) ** 2) * (ftz > 0.045)
            crow = np.exp(-((np.abs(ftx) - 0.050) / 0.012) ** 2 - ((fty - (eye_y_f - 0.002)) / 0.010) ** 2) * (ftz > 0.03)
            ueye = np.exp(-((np.abs(ftx) - 0.030) / 0.015) ** 2 - ((fty - (eye_y_f - 0.013)) / 0.005) ** 2) * (ftz > 0.045)
            amp = age_amp * (1.15 if is_male else 0.92)
            f_disp += amp * (-0.00075 * naso + 0.00038 * np.sin(fty * 340.0) * fh_w
                             - 0.00032 * np.sin((fty - eye_y_f) * 520.0 + np.abs(ftx) * 180.0) * crow - 0.00046 * ueye)
        fme.vertices.foreach_set("co", (fco + fvn * f_disp[:, None]).ravel())
        fme.update()

        face_bakes[f"face_n_{fset}"] = bake_tex(face_low, face_high, "NORMAL", 1024, cage_extrusion=0.012, max_ray=0.025).astype(np.float32)
        face_bakes[f"face_ao_{fset}"] = bake_tex(face_low, face_high, "AO", 1024, cage_extrusion=0.012, max_ray=0.025).astype(np.float32)
        for ob in (face_low, face_high):
            me_tmp = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            bpy.data.meshes.remove(me_tmp)

    # 3. Garment Cloth Sim + Multires Fold Sculpt -> MakeHuman Body UV Normal + AO Bake (1024x1024)
    # Build combined shirt + trousers garment shell on MakeHuman body UV
    top_mask = D.top(D.y["hip"] - 0.04, D.y["wrist"] + 0.03, neck=0.03, front_drop=0.04)
    bot_mask = D.bottom(D.y["waist"] - 0.01, D.y["ankle"] + 0.045)
    g_mask = top_mask | bot_mask
    g_ids, g_F = HU._sub(g_mask, B.body_faces)
    g_FUV = HU.body_uv()
    g_P = V[g_ids] + D.N[g_ids] * 0.012
    cloth_low = make_mesh_obj("ClothLow", g_P, g_F, g_FUV, flip_v=True)

    # Collision on BodyLow, Cloth sim on ClothHigh
    body_low.modifiers.new("Collision", "COLLISION")
    body_low.collision.thickness_outer = 0.005
    cloth_high = cloth_low.copy()
    cloth_high.data = cloth_low.data.copy()
    cloth_high.name = "ClothHigh"
    sc.collection.objects.link(cloth_high)

    # Pin neckline, shoulder tops, and waistband so cloth hangs naturally with real creases
    pin = cloth_high.vertex_groups.new(name="pin")
    for vi, p_w in enumerate(g_P):
        at_neck = p_w[1] > D.y["shoulder"] - 0.05
        at_waist = abs(p_w[1] - (D.y["waist"] - 0.01)) < 0.025
        at_hem = p_w[1] < D.y["ankle"] + 0.065
        if at_neck or at_waist or at_hem:
            pin.add([vi], 1.0, "REPLACE")
        elif abs(p_w[0]) > 0.2:
            pin.add([vi], 0.35, "REPLACE")

    cm = cloth_high.modifiers.new("Cloth", "CLOTH")
    cm.settings.vertex_group_mass = "pin"
    cm.settings.quality = 4
    cm.settings.mass = 0.25
    cm.settings.tension_stiffness = 12.0
    cm.settings.compression_stiffness = 12.0
    cm.settings.bending_stiffness = 0.4
    cm.collision_settings.use_collision = True
    cm.collision_settings.distance_min = 0.005

    for fr in range(1, 9):
        sc.frame_set(fr)
    dg = bpy.context.evaluated_depsgraph_get()
    cloth_sim_me = bpy.data.meshes.new_from_object(cloth_high.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    cloth_high.modifiers.clear()
    cloth_high.data = cloth_sim_me

    # Multires fold sculpt on top of cloth sim for crisp joint tension folds (elbow, armpit, waist, knee, vertical drape)
    cmr = cloth_high.modifiers.new("Multires", "MULTIRES")
    bpy.context.view_layer.objects.active = cloth_high
    bpy.ops.object.multires_subdivide(modifier=cmr.name, mode="CATMULL_CLARK")
    bpy.ops.object.modifier_apply(modifier=cmr.name)

    cme = cloth_high.data
    cn = len(cme.vertices)
    cco = np.empty(cn * 3, dtype=np.float32)
    cvn = np.empty(cn * 3, dtype=np.float32)
    cme.vertices.foreach_get("co", cco)
    cme.vertex_normals.foreach_get("vector", cvn)
    cco = cco.reshape(-1, 3)
    cvn = cvn.reshape(-1, 3)
    cx, cy, cz = cco[:, 0], cco[:, 2], -cco[:, 1]
    arm_w = np.clip((np.abs(cx) - 0.16) / 0.06, 0.0, 1.0)
    elbow_fold = np.exp(-((cy - elbow_y) / 0.045) ** 2) * arm_w * np.sin(cy * 150.0 + cx * 25.0) * 0.0028
    armpit_fold = np.exp(-((cy - (D.y["shoulder"] - 0.08)) / 0.05) ** 2) * np.exp(-((np.abs(cx) - 0.14) / 0.04) ** 2) * np.sin(cy * 130.0 + cz * 90.0) * 0.0026
    waist_fold = np.exp(-((cy - (D.y["waist"] - 0.02)) / 0.05) ** 2) * np.sin(cy * 145.0 + np.sin(cx * 35.0) * 1.4) * 0.0028
    knee_fold = np.exp(-((cy - knee_y) / 0.055) ** 2) * (1.0 - arm_w) * np.sin(cy * 140.0 + cz * 30.0) * 0.0032
    drape_pleat = np.sin(np.arctan2(cx, cz) * 12.0 + cy * 18.0) * 0.0016
    c_disp = elbow_fold + armpit_fold + waist_fold + knee_fold + drape_pleat
    cme.vertices.foreach_set("co", (cco + cvn * c_disp[:, None]).ravel())
    cme.update()

    cloth_n_bake = bake_tex(cloth_low, cloth_high, "NORMAL", 1024, cage_extrusion=0.025, max_ray=0.05)
    cloth_ao_bake = bake_tex(cloth_low, cloth_high, "AO", 1024, cage_extrusion=0.025, max_ray=0.05)

    # 4. Fabric Swatch Cycles Normal + AO Bake (512x512 per tile -> 8 tiles in 2048x1024)
    # Build a planar swatch mesh and a subdivided high-res swatch to bake crisp weave + cloth tension normal/AO
    sw_low = bpy.data.meshes.new("SwatchLow")
    sw_low.from_pydata([(-0.5, -0.5, 0.0), (0.5, -0.5, 0.0), (0.5, 0.5, 0.0), (-0.5, 0.5, 0.0)], [], [(0, 1, 2, 3)])
    uvl = sw_low.uv_layers.new(name="UVMap")
    uvl.data.foreach_set("uv", np.array([0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0], dtype=np.float32))
    sw_low_ob = bpy.data.objects.new("SwatchLow", sw_low)
    sc.collection.objects.link(sw_low_ob)

    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=128, y_segments=128, size=0.5)
    sw_hi = bpy.data.meshes.new("SwatchHigh")
    bm.to_mesh(sw_hi)
    bm.free()
    sw_hi.polygons.foreach_set("use_smooth", [True] * len(sw_hi.polygons))
    sw_hi_ob = bpy.data.objects.new("SwatchHigh", sw_hi)
    sc.collection.objects.link(sw_hi_ob)

    base_z = np.zeros(len(sw_hi.vertices), dtype=np.float32)
    hi_co = np.empty(len(sw_hi.vertices) * 3, dtype=np.float32)
    sw_hi.vertices.foreach_get("co", hi_co)
    hi_co = hi_co.reshape(-1, 3)
    sx, sy = (hi_co[:, 0] + 0.5) * 2.0 * np.pi, (hi_co[:, 1] + 0.5) * 2.0 * np.pi

    fab_n_tiles = []
    fab_ao_tiles = []
    sc.world.light_settings.distance = 0.08
    for idx, kind in enumerate(FABRICS):
        if kind == "cotton":
            z = 0.0028 * np.where((np.floor(sx * 24 / np.pi) + np.floor(sy * 24 / np.pi)) % 2 == 0, np.sin(sx * 24), np.sin(sy * 24))
        elif kind == "silk":
            z = 0.0014 * np.sin(sx * 48) + 0.0015 * np.sin(sx * 3.0 + sy * 2.0)
        elif kind == "denim":
            z = 0.0032 * np.sin((sx + sy) * 22.0) + 0.001 * np.sin(sx * 6.0)
        elif kind == "khaki":
            z = 0.0024 * np.sin((sx * 2.0 + sy) * 18.0)
        elif kind == "hivis":
            z = -0.0035 * (np.sin(sx * 20.0) * np.sin(sy * 20.0) > 0.5).astype(np.float32)
        elif kind == "plastic":
            z = 0.0035 * np.abs(np.sin(sx * 2.0 + 1.5 * np.sin(sy * 3.0)) * np.sin(sy * 2.0))
        elif kind == "weave":
            z = 0.0028 * np.sin(sx * 8.0) + 0.0012 * (np.sin(sx * 44.0) * 0.5 + 0.5) ** 4
        elif kind == "leather":
            z = 0.0024 * (np.sin(sx * 16.0) * np.cos(sy * 16.0) + 0.5 * np.sin(sx * 31.0 + sy * 23.0))
        elif kind == "raw_silk":  # vải thô / đũi: slubbed irregular warp & weft
            slub_x = np.sin(sx * 18.0) + 0.45 * np.sin(sx * 5.0 + sy * 2.0)
            slub_y = np.sin(sy * 20.0) + 0.45 * np.sin(sy * 6.0 - sx * 3.0)
            z = 0.0024 * np.where((np.floor(sx * 18 / np.pi) + np.floor(sy * 20 / np.pi)) % 2 == 0, slub_x, slub_y)
        elif kind == "brocade":  # thổ cẩm: raised diamond & chevron woven motif
            dia = np.abs(((sx / np.pi * 4.0) % 2.0) - 1.0) + np.abs(((sy / np.pi * 4.0) % 2.0) - 1.0)
            band = (dia < 0.85).astype(np.float32) * 0.5 + (np.abs(dia - 1.0) < 0.2).astype(np.float32) * 0.5
            z = 0.0028 * band + 0.0012 * np.sin(sx * 28.0) * np.sin(sy * 28.0)
        elif kind == "linen":  # vải lanh / gai: crisp handspun cross-weave
            z = 0.0026 * np.where((np.floor(sx * 16 / np.pi) + np.floor(sy * 16 / np.pi)) % 2 == 0, np.sin(sx * 16), np.sin(sy * 16))
        elif kind == "raincoat":  # vải áo mưa: fine ripstop grid + smooth waterproof folds
            grid = np.maximum((np.cos(sx * 14.0) > 0.92).astype(np.float32), (np.cos(sy * 14.0) > 0.92).astype(np.float32))
            z = 0.0014 * grid + 0.0028 * np.sin(sx * 2.0 + np.sin(sy * 3.0)) * np.cos(sy * 2.0)
        elif kind == "satin":  # lụa tơ tằm bóng: fine diagonal silk twill
            z = 0.0011 * np.sin(sx * 44.0 + sy * 22.0) + 0.0012 * np.sin(sx * 2.0 + sy * 3.0)
        elif kind == "burlap":  # vải bố: coarse open weave
            z = 0.0036 * np.where((np.floor(sx * 10 / np.pi) + np.floor(sy * 10 / np.pi)) % 2 == 0, np.sin(sx * 10), np.sin(sy * 10))
        elif kind == "wool":  # dạ / len: herringbone twill
            hb = np.sin((sx + np.where(np.floor(sx * 4 / np.pi) % 2 == 0, sy, -sy)) * 16.0)
            z = 0.0025 * hb
        else:  # canvas: heavy duck basket weave
            z = 0.0028 * (np.sin(sx * 20.0) + np.sin(sy * 20.0)) * 0.5
        co_t = hi_co.copy()
        co_t[:, 2] = base_z + z
        sw_hi.vertices.foreach_set("co", co_t.ravel())
        sw_hi.update()
        fab_n_tiles.append(bake_tex(sw_low_ob, sw_hi_ob, "NORMAL", 512, cage_extrusion=0.015, max_ray=0.03))
        fab_ao_tiles.append(bake_tex(sw_low_ob, sw_hi_ob, "AO", 512, cage_extrusion=0.015, max_ray=0.03))

    np.savez_compressed(
        out_npz,
        skin_n=skin_n_bake.astype(np.float32),
        skin_ao=skin_ao_bake.astype(np.float32),
        **face_bakes,
        cloth_n=cloth_n_bake.astype(np.float32),
        cloth_ao=cloth_ao_bake.astype(np.float32),
        fab_n=np.stack(fab_n_tiles, 0).astype(np.float32),
        fab_ao=np.stack(fab_ao_tiles, 0).astype(np.float32),
    )


# --- skin, in MakeHuman's UV layout -----------------------------------------------------------------------------------
def _rasterize_uv_maps(n, faces, fuvs, vals):
    """Smoothly interpolate per-vertex masks across mesh triangles into (n, n) UV maps (zero dot gaps)."""
    maps = {k: np.zeros((n, n), dtype=np.float64) for k in vals}
    wsum = np.zeros((n, n), dtype=np.float64)
    for f, uvs in zip(faces, fuvs):
        pts = [(u * (n - 1), v * (n - 1)) for u, v in uvs]
        if max(u for u, _ in uvs) - min(u for u, _ in uvs) > 0.45:
            continue
        for tri in ((0, 1, 2),) if len(f) == 3 else ((0, 1, 2), (0, 2, 3)):
            i0, i1, i2 = f[tri[0]], f[tri[1]], f[tri[2]]
            x0, y0 = pts[tri[0]]
            x1, y1 = pts[tri[1]]
            x2, y2 = pts[tri[2]]
            den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
            if abs(den) < 1e-6:
                continue
            ix0 = max(0, int(np.floor(min(x0, x1, x2))))
            ix1 = min(n - 1, int(np.ceil(max(x0, x1, x2))))
            iy0 = max(0, int(np.floor(min(y0, y1, y2))))
            iy1 = min(n - 1, int(np.ceil(max(y0, y1, y2))))
            gx, gy = np.meshgrid(np.arange(ix0, ix1 + 1), np.arange(iy0, iy1 + 1))
            l0 = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / den
            l1 = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / den
            l2 = 1.0 - l0 - l1
            inside = (l0 >= -0.05) & (l1 >= -0.05) & (l2 >= -0.05)
            if not inside.any():
                continue
            ys, xs = gy[inside], gx[inside]
            la, lb, lc = l0[inside].clip(0, 1), l1[inside].clip(0, 1), l2[inside].clip(0, 1)
            ls = np.maximum(la + lb + lc, 1e-9)
            la, lb, lc = la / ls, lb / ls, lc / ls
            wsum[ys, xs] += 1.0
            for k, arr in vals.items():
                maps[k][ys, xs] += la * arr[i0] + lb * arr[i1] + lc * arr[i2]
    ok = wsum > 0
    for k in maps:
        m = np.where(ok, maps[k] / np.maximum(wsum, 1.0), 0.0)
        w = ok.astype(float)
        for _ in range(3):
            m_b = sum(np.roll(np.roll(m, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
            w_b = sum(np.roll(np.roll(w, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
            m = np.where(ok, m, np.where(w_b > 1e-3, m_b / np.maximum(w_b, 1e-3), 0.0))
            w = np.where(ok, 1.0, w_b)
        maps[k] = m.clip(0.0, 1.0)
    return maps


def region_maps(n):
    """Face regions rasterized continuously into UV space from MakeHuman's own targets (humans.base())."""
    import humans as HU
    B = HU.base()
    vals = {"face": (B.W18[:, HU.BI["head"]] + B.W18[:, HU.BI["jaw"]]).clip(0, 1), "brow": B.brow, "lips": B.lips,
            "hands": B.W18[:, [HU.BI[b] for b in HU.BONES if b.split("_")[0] in HU.FINGERS or b.startswith("hand")]].sum(1),
            "nose": B.nose}
    fuvs = [B.fuv[tuple(int(i) for i in f)] for f in B.body_faces]
    return _rasterize_uv_maps(n, B.body_faces, fuvs, vals)


def skin(n, R, baked_n=None, baked_ao=None):
    """Skin albedo + roughness + Blender-baked Multires tangent-space normal map (+Y up)."""
    fine = fbm(n, 64, 3, 21)
    pores = dots(n, int(n * n * 0.005), 0.9, 1.5, 31)
    a = 1 - 0.006 * (fine - 0.5) - 0.0045 * pores
    col = np.stack([a, a * 0.986, a * 0.974], -1)
    if baked_ao is not None:
        ao = 0.88 + 0.12 * baked_ao[..., 0]
        col *= ao[..., None]

    def blur(m, k=2):
        for _ in range(k):
            m = sum(np.roll(np.roll(m, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
        return m

    br = blur(R["brow"] ** 1.15, 2)
    strokes = 0.68 + 0.32 * blur((np.sin(np.add.outer(np.arange(n) * 0.7, np.arange(n) * 2.0)) * 0.5 + 0.5), 1)
    col *= (1 - 0.56 * (br * strokes).clip(0, 1))[..., None]
    lp = blur(R["lips"], 2)
    edge = np.clip(np.hypot(np.roll(lp, 1, 0) - np.roll(lp, -1, 0), np.roll(lp, 1, 1) - np.roll(lp, -1, 1)) * 4, 0, 1)
    lines = (np.sin(np.arange(n) * 1.4)[None, :] * 0.5 + 0.5) ** 2
    col *= (1 - 0.10 * edge - 0.03 * lp * lines)[..., None]
    col[..., 0] *= (1 + 0.04 * lp)
    col[..., 1] *= (1 - 0.015 * lp)
    rough = 0.58 + 0.025 * pores - 0.2 * lp
    h = -0.04 * pores + 0.55 * blur(lp, 3) + 0.40 * blur(R["nose"], 4) - 0.08 * lp * lines + 0.08 * br * strokes
    micro_n = normal_from(h, 0.45)
    nm = combine_normals(baked_n, micro_n, 1.0, 0.45) if baked_n is not None else micro_n
    return np.concatenate([col / 1.18, rough[..., None]], -1).clip(0, 1), nm


# --- fabrics (tileable 2-D patterns + Blender-baked swatch normal & AO) -----------------------------------------------
def tile(kind, n, baked_n=None, baked_ao=None):
    y, x = np.mgrid[0:n, 0:n] / n * 2 * np.pi
    f = fbm(n, 4, 3, 100 + FABRICS.index(kind))
    if kind == "cotton":
        warp, weft = np.sin(x * 48) * 0.5 + 0.5, np.sin(y * 48) * 0.5 + 0.5
        h = np.where((np.floor(x * 48 / np.pi) + np.floor(y * 48 / np.pi)) % 2 == 0, warp, weft)
        alb, rough = 0.89 + 0.095 * h - 0.05 * (f - 0.5), 0.9 - 0.04 * h
    elif kind == "silk":
        h = (np.sin(x * 160) * 0.5 + 0.5) * 0.29 + 0.17 * np.sin(x * 6 + y * 4)
        alb, rough = 0.965 + 0.035 * h, 0.40 + 0.06 * h
    elif kind == "denim":
        tw = np.sin((x + y) * 40) * 0.5 + 0.5
        sp = (fbm(n, 32, 2, 5) > 0.62).astype(float)
        h = tw
        alb, rough = 0.78 + 0.14 * tw + 0.13 * sp, 0.85
    elif kind == "khaki":
        tw = np.sin((x * 2 + y) * 30) * 0.5 + 0.5
        h = tw
        alb, rough = 0.9 + 0.07 * tw - 0.04 * (f - 0.5), 0.88
    elif kind == "hivis":
        hole = ((np.sin(x * 40) * np.sin(y * 40)) > 0.55).astype(float)
        h = 1 - hole
        alb, rough = 1 - 0.25 * hole, 0.7
    elif kind == "plastic":
        cr = np.abs(np.sin(x * 3 + 4 * f) * np.sin(y * 2 - 3 * f))
        h = cr
        alb, rough = 0.95 + 0.05 * cr, 0.25 + 0.15 * cr
    elif kind == "weave":
        strip = np.sin(x * 12) * 0.5 + 0.5
        vein = (np.sin(x * 96) * 0.5 + 0.5) ** 8
        h = strip * 0.6 + vein * 0.4
        alb, rough = 0.86 + 0.1 * strip - 0.08 * vein + 0.05 * (f - 0.5), 0.8
    elif kind == "leather":
        g = fbm(n, 24, 3, 9)
        h = g
        alb, rough = 0.88 + 0.12 * g, 0.55 + 0.2 * g
    elif kind == "raw_silk":  # vải thô / đũi: slubbed raw silk / linen blend
        slub = np.sin(x * 36 + 2.0 * f) * 0.5 + 0.5
        weft = np.sin(y * 40 + 1.5 * fbm(n, 8, 2, 111)) * 0.5 + 0.5
        h = np.where((np.floor(x * 36 / np.pi) + np.floor(y * 40 / np.pi)) % 2 == 0, slub, weft)
        alb, rough = 0.865 + 0.115 * h - 0.06 * (f - 0.5), 0.78 - 0.08 * h
    elif kind == "brocade":  # thổ cẩm: woven geometric diamond/chevron brocade relief
        dia = np.abs(((x / np.pi * 4.0) % 2.0) - 1.0) + np.abs(((y / np.pi * 4.0) % 2.0) - 1.0)
        motif = ((dia < 0.85) | (np.abs(dia - 1.0) < 0.18)).astype(float)
        tw = np.sin(x * 56) * np.sin(y * 56) * 0.5 + 0.5
        h = 0.65 * motif + 0.35 * tw
        alb, rough = 0.80 + 0.18 * motif + 0.04 * tw, 0.84 - 0.10 * motif
    elif kind == "linen":  # vải lanh / gai: organic handspun hemp/linen weave
        warp, weft = np.sin(x * 32) * 0.5 + 0.5, np.sin(y * 32) * 0.5 + 0.5
        h = np.where((np.floor(x * 32 / np.pi) + np.floor(y * 32 / np.pi)) % 2 == 0, warp, weft)
        alb, rough = 0.845 + 0.115 * h - 0.06 * (f - 0.5), 0.90 - 0.05 * h
    elif kind == "raincoat":  # vải áo mưa: coated ripstop PVC/nylon
        grid = np.maximum((np.cos(x * 28) > 0.90).astype(float), (np.cos(y * 28) > 0.90).astype(float))
        cr = np.abs(np.sin(x * 2 + 3 * f) * np.sin(y * 2 - 2.5 * f))
        h = 0.4 * grid + 0.6 * cr
        alb, rough = 0.94 + 0.06 * cr - 0.04 * grid, 0.22 + 0.12 * cr
    elif kind == "satin":  # lụa tơ tằm bóng: lustrous diagonal silk twill
        h = (np.sin(x * 120 + y * 60) * 0.5 + 0.5) * 0.25 + 0.18 * np.sin(x * 4 + y * 5)
        alb, rough = 0.97 + 0.03 * h, 0.32 + 0.08 * h
    elif kind == "burlap":  # vải bố: coarse jute weave
        warp, weft = np.sin(x * 20) * 0.5 + 0.5, np.sin(y * 20) * 0.5 + 0.5
        h = np.where((np.floor(x * 20 / np.pi) + np.floor(y * 20 / np.pi)) % 2 == 0, warp, weft)
        alb, rough = 0.82 + 0.14 * h - 0.08 * (f - 0.5), 0.94 - 0.04 * h
    elif kind == "wool":  # dạ / len: soft felted herringbone
        hb = np.sin((x + np.where(np.floor(x * 4 / np.pi) % 2 == 0, y, -y)) * 32) * 0.5 + 0.5
        h = 0.65 * hb + 0.35 * fbm(n, 16, 2, 121)
        alb, rough = 0.86 + 0.10 * hb - 0.05 * (f - 0.5), 0.91 - 0.04 * hb
    else:  # canvas: heavy duck basket weave
        h = (np.sin(x * 40) * 0.5 + 0.5 + np.sin(y * 40) * 0.5 + 0.5) * 0.5
        alb, rough = 0.88 + 0.08 * h - 0.04 * (f - 0.5), 0.88
    a = np.broadcast_to(np.asarray(alb, float), (n, n)).copy()
    if baked_ao is not None:
        a *= (0.82 + 0.18 * baked_ao[..., 0])
    micro_n = normal_from(np.asarray(h, float), 1.18)
    nm = combine_normals(baked_n, micro_n, 0.85, 0.85) if baked_n is not None else micro_n
    return np.stack([a, a, a, np.broadcast_to(np.asarray(rough, float), (n, n))], -1), nm


def fabrics(t, baked_n=None, baked_ao=None):
    A = np.zeros((4 * t, 4 * t, 4))
    N = np.zeros((4 * t, 4 * t, 3))
    for i, k in enumerate(FABRICS):
        bn = baked_n[i] if baked_n is not None else None
        bao = baked_ao[i] if baked_ao is not None else None
        a, nm = tile(k, t, bn, bao)
        r, c = divmod(i, 4)
        A[r * t:(r + 1) * t, c * t:(c + 1) * t] = a
        N[r * t:(r + 1) * t, c * t:(c + 1) * t] = nm
    return A, N


# --- hair strands for cards ------------------------------------------------------------------------------------------
def hair(n):
    """Multi-column dense silky hair lock atlas (4 columns across u): solid coverage (>= 0.88) over root & shaft so
    alphaTest never punches scalp pinholes, tapering cleanly into layered pointed strand locks at bottom 22% tips."""
    u = np.arange(n) / n
    v = np.arange(n)[:, None] / n
    r = np.random.default_rng(7)
    cov = np.zeros((n, n))
    shade = np.zeros((n, n))
    for col_i in range(4):
        u_lo, u_hi = col_i * 0.25, (col_i + 1) * 0.25
        su = (u[None, :] - u_lo) / 0.25
        in_col = (u[None, :] >= u_lo) & (u[None, :] < u_hi)
        # Continuous solid sheet across ribbon width (only 2.5% side fade) so horizontal/angled cards never stripe
        edge_soft = np.clip((su - 0.005) / 0.025, 0.0, 1.0) * np.clip((0.995 - su) / 0.025, 0.0, 1.0)
        tip_split = 0.72 if col_i == 3 else 0.78
        base_cov = np.where(v < tip_split, 0.96, np.clip(1.0 - (v - tip_split) / (0.94 - tip_split), 0.0, 0.96)) * edge_soft
        # Wide silky layered lock tips (zero narrow 2px gaps that jagged alphaTest could chew)
        tips = np.zeros((n, n))
        n_locks = 6 if col_i < 3 else 5
        for li in range(n_locks):
            cx = (li + 0.5) / n_locks + r.uniform(-0.02, 0.02)
            lw = (0.165 if col_i < 3 else 0.130) * np.clip(1.0 - np.maximum(0.0, v - tip_split) / 0.28, 0.18, 1.0)
            ll = r.uniform(0.88, 0.995)
            wav = 0.020 * np.sin(v * r.uniform(6, 10) + li * 1.1)
            dl = np.abs(su - cx - wav) / np.maximum(lw, 1e-3)
            lk = np.clip(1.0 - dl * dl, 0.0, 1.0) * np.clip((ll - v) / 0.10, 0.0, 1.0) * edge_soft
            tips = np.maximum(tips, lk)
        c_col = np.maximum(base_cov, tips) * in_col
        # Fine anisotropic strand streaks + subtle root depth + silky mid-shaft specular sheen in RGB
        strands = (0.78 + 0.22 * np.sin(su * np.pi * (44 + col_i * 6) + 0.6 * np.sin(v * 9.0 + col_i)))
        root_sh = 0.72 + 0.28 * np.clip(v / 0.22, 0.0, 1.0)
        mid_glint = 0.10 * np.exp(-((v - 0.44) / 0.16) ** 2) * (0.6 + 0.4 * np.cos(su * np.pi * 24))
        sh_col = np.clip(strands * root_sh + mid_glint, 0.0, 1.0)
        cov = np.maximum(cov, c_col)
        shade = np.maximum(shade, sh_col * (c_col > 0.05))
    col = np.stack([shade, shade, shade], -1) * 0.86 + 0.14
    return np.concatenate([col, cov[..., None]], -1).clip(0.0, 1.0)


# --- the face tier "f": head UVs of humans.Dresser.face() -------------------------------------------------------------
def face_maps(n):
    """Region masks in the face tier's UV space, rasterized continuously across head triangles + pixel-exact brow/lash."""
    import humans as HU
    B = HU.base()
    V = HU.skeleton()["V"]
    D = HU.Dresser(V)
    region = D.inbody & (D.headw > 0.5)
    ids, F_hd = HU._sub(region, B.body_faces)
    eye = V[B.eye_obj[1]]
    zc = (V[region, 2].max() + V[region, 2].min()) / 2
    ey = eye[:, 1].mean()
    P_hd = V[ids]
    u = np.clip(0.5 + np.arctan2(P_hd[:, 0], P_hd[:, 2] - zc) / 3.8, 0, 1)
    v = np.clip(0.55 + (P_hd[:, 1] - ey) / 0.3, 0, 1)
    vals = {"lips": B.lips[ids], "cheek": B.cheek[ids], "nose": B.nose[ids],
            "px": P_hd[:, 0], "py": P_hd[:, 1], "pz": P_hd[:, 2],
            "jaw": B.W18[ids, HU.BI["jaw"]]}
    fuvs = [tuple((float(u[i]), float(v[i])) for i in f) for f in F_hd]
    out = _rasterize_uv_maps(n, F_hd, fuvs, vals)
    # Denormalize negative/signed world coords: _rasterize_uv_maps clips 0..1, so store shifted px/py/pz via explicit maps:
    # Actually re-compute px, py, pz directly in analytic face UV space (exact continuous 3D surface for brow/lash/tzone!)
    yy, xx = np.mgrid[0:n, 0:n] / max(1, n - 1)
    ang = (xx - 0.5) * 3.8
    py = ey + (yy - 0.55) * 0.3
    # Eye centers (left & right) in face UV
    brow_m = np.zeros((n, n), dtype=np.float64)
    lash_m = np.zeros((n, n), dtype=np.float64)
    orb_m = np.zeros((n, n), dtype=np.float64)
    for side in (eye[:, 0] > 0, eye[:, 0] <= 0):
        e = eye[side].mean(0)
        ex_u = 0.5 + np.arctan2(e[0], e[2] - zc) / 3.8
        # Arc distance from eye center along head circumference (~0.088 m radius)
        dx = (xx - ex_u) * 3.8 * 0.088 * np.sign(e[0])
        dy = py - e[1]
        arch = 0.0175 + 0.0038 * np.cos(np.clip(dx / 0.028, -1, 1) * 1.45)
        thick = 0.0033 * (1.0 - 0.45 * np.clip(dx / 0.028, 0.0, 1.0)) * (1.0 - 0.20 * np.clip(-dx / 0.018, 0.0, 1.0))
        ok_x = np.exp(-np.maximum(0.0, np.abs(dx - 0.004) - 0.017) ** 2 / (2 * 0.0028 ** 2))
        brow_m = np.maximum(brow_m, ok_x * np.exp(-((dy - arch) / np.maximum(thick, 1e-4)) ** 2))
        # Crisp upper-eyelid lash arc only (prevents raccoon under-eye dark circles)
        upper_y = 0.0058 + 0.0018 * np.cos(np.clip(dx / 0.014, -1, 1) * 1.5)
        ok_l = np.exp(-np.maximum(0.0, np.abs(dx) - 0.012) ** 2 / (2 * 0.0022 ** 2))
        lash_m = np.maximum(lash_m, ok_l * np.exp(-((dy - upper_y) / 0.0020) ** 2))
        # Soft orbital upper-lid crease depth under the brow ridge
        orb_y = 0.0105 + 0.0025 * np.cos(np.clip(dx / 0.018, -1, 1) * 1.4)
        ok_o = np.exp(-np.maximum(0.0, np.abs(dx - 0.002) - 0.015) ** 2 / (2 * 0.0045 ** 2))
        orb_m = np.maximum(orb_m, ok_o * np.exp(-((dy - orb_y) / 0.006) ** 2))
    out["brow"] = brow_m.clip(0, 1)
    out["lash"] = lash_m.clip(0, 1)
    out["orb"] = orb_m.clip(0, 1)
    out["tzone"] = (np.exp(-((xx - 0.5) / 0.08) ** 2) * (py > ey + 0.012) + out["nose"]).clip(0, 1)
    return out


def _resize(arr, n):
    try:
        from PIL import Image
        return np.asarray(Image.fromarray((arr * 65535).astype(np.uint16)).resize((n, n), Image.BICUBIC), float) / 65535
    except ImportError:
        # Simple bilinear resample in numpy when running directly inside Blender without PIL
        h0, w0 = arr.shape[:2]
        ys = np.linspace(0, h0 - 1, n)
        xs = np.linspace(0, w0 - 1, n)
        y0, x0 = np.floor(ys).astype(int), np.floor(xs).astype(int)
        y1, x1 = np.minimum(y0 + 1, h0 - 1), np.minimum(x0 + 1, w0 - 1)
        fy, fx = (ys - y0)[:, None], (xs - x0)[None, :]
        return (arr[y0][:, x0] * (1 - fy) * (1 - fx) + arr[y0][:, x1] * (1 - fy) * fx +
                arr[y1][:, x0] * fy * (1 - fx) + arr[y1][:, x1] * fy * fx)


def face_tex(n, baked_n=None, baked_ao=None, variant="young_f_soft"):
    """Close-range 1024x1024 face detail + Blender Multires-baked tangent-space normal map (+Y up) per face variant."""
    R = {k: _resize(m, n).clip(0, 1) for k, m in face_maps(256).items()}
    macro = FACE_VARIANTS.get(variant, FACE_VARIANTS["young_f_soft"])
    st = FACE_STYLE.get(variant, FACE_STYLE["young_f_soft"])
    v_idx = list(FACE_VARIANTS).index(variant) if variant in FACE_VARIANTS else 0
    is_male = macro["gender"] > 0.5
    age_k = st["age_k"]
    fine = fbm(n, 64, 3, 71 + v_idx * 17)
    pores = dots(n, int(n * n * (0.0068 if is_male else 0.0044)), 0.9, 1.65 if age_k > 0.5 else 1.4, 73 + v_idx * 19)
    a = 1 - 0.007 * (fine - 0.5) - (0.0085 if is_male else 0.005) * pores
    tone = st["tone"]
    col = np.stack([a * tone[0], a * tone[1], a * tone[2]], -1)
    if baked_ao is not None:
        ao_s = baked_ao[..., 0].copy()
        for _ in range(8):
            ao_s = sum(np.roll(np.roll(ao_s, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
        col *= (0.93 + 0.07 * ao_s.clip(0.75, 1.0))[..., None]
    blush = (0.015, -0.004, -0.008) if is_male else (0.036 if variant == "young_f_makeup" else 0.026, -0.002, -0.008)
    col *= (1 + np.stack(blush) * (R["cheek"] + R["nose"] * 0.7)[..., None])
    yy, xx = np.mgrid[0:n, 0:n] / n
    sl = np.where(xx > 0.5, 1, -1)
    hairs = 0.62 + 0.38 * (np.sin(yy * 1400 + sl * xx * 480 + 2.2 * fbm(n, 48, 2, 79 + v_idx * 7)) * 0.5 + 0.5)
    br = np.clip((R["brow"] - (0.18 if is_male else 0.22)) / 0.38, 0, 1)
    br = br * br * (3 - 2 * br)
    col *= (1 - (br * (st["brow"] + 0.14 * hairs)).clip(0, 0.72))[..., None]
    # Soft upper-orbital bone & crease depth under the brow ridge
    col *= (1 - (0.14 if is_male else 0.10) * R["orb"])[..., None]
    lp = R["lips"]
    lp_s = lp.copy()
    for _ in range(2):
        lp_s = sum(np.roll(np.roll(lp_s, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
    edge = np.clip(np.hypot(np.roll(lp_s, 1, 0) - np.roll(lp_s, -1, 0), np.roll(lp_s, 1, 1) - np.roll(lp_s, -1, 1)) * 4, 0, 1)
    lines = (np.sin(xx * n * 0.18) * 0.5 + 0.5) ** 2
    col *= (1 + np.stack(st["lip"]) * lp[..., None])
    col *= (1 - 0.06 * edge - 0.025 * lp * lines)[..., None]
    # Crisp upper-eyelash arc + subtle wing for makeup variant
    lash_str = st["lash"] * R["lash"]
    if st["wing"] > 0:
        wing_m = np.exp(-((yy - 0.556) / 0.0045) ** 2 - ((np.abs(xx - 0.5) - 0.122) / 0.012) ** 2)
        lash_str = np.maximum(lash_str, wing_m * st["wing"])
    col *= (1 - lash_str)[..., None]
    if is_male and st["jaw"] > 0:
        # Subtle lower-jaw/chin stubble well below lower lip border (yy < 0.275 keeps under-lip sulcus speck-free)
        jaw_m = R["jaw"] * (1.0 - lp_s) * np.clip((0.275 - yy) / 0.10, 0, 1)
        stubble = dots(n, int(n * n * 0.0035), 0.7, 1.1, 91 + v_idx) * jaw_m
        col *= (1 - st["jaw"] * 0.85 * jaw_m - (0.042 if age_k > 0.5 else 0.030) * stubble)[..., None]
    if st["mustache"] > 0:
        # Tailored mustache centered squarely on upper philtrum (between upper lip 0.344 & nostrils 0.375)
        must_y = 0.357
        must_h = 0.0085 * (1.0 - 0.35 * np.abs(xx - 0.5) / 0.056)
        must_m = np.exp(-((yy - must_y) / np.maximum(must_h, 0.003)) ** 2 - ((xx - 0.5) / 0.052) ** 2)
        must_m *= (1.0 - np.clip(lp_s * 1.4, 0, 1)) * (1.0 - np.clip(R["nose"] * 1.6, 0, 1))
        m_hairs = 0.62 + 0.38 * (np.sin(xx * 900.0 + yy * 200.0) * 0.5 + 0.5)
        col *= (1 - st["mustache"] * must_m * m_hairs)[..., None]
    if age_k > 0:
        # Forehead, nasolabial & under-eye character shading scaled by age_k
        fh_m = np.exp(-((yy - 0.77) / 0.06) ** 2 - ((xx - 0.5) / 0.14) ** 2) * (0.5 + 0.5 * np.sin(yy * 180.0))
        ue_m = np.exp(-((yy - 0.505) / 0.015) ** 2 - ((np.abs(xx - 0.5) - 0.075) / 0.04) ** 2)
        naso_m = np.exp(-((np.abs(xx - 0.5) - 0.068) / 0.015) ** 2 - ((yy - 0.370) / 0.042) ** 2)
        col *= (1 - age_k * (0.055 * fh_m + 0.075 * ue_m + 0.065 * naso_m))[..., None]
    rough = (0.63 if age_k > 0.5 else 0.58) - 0.09 * R["tzone"].clip(0, 1) - (0.04 if is_male else (0.09 if variant == "young_f_makeup" else 0.06)) * lp + 0.035 * pores
    h = -0.04 * pores + 0.09 * br * hairs - 0.018 * lp * lines + 0.025 * edge * lp
    if age_k > 0:
        h += -0.07 * age_k * np.exp(-((yy - 0.77) / 0.06) ** 2 - ((xx - 0.5) / 0.14) ** 2) * np.sin(yy * 180.0)
    micro_n = normal_from(h, 0.45)
    nm = combine_normals(baked_n, micro_n, 1.0, 0.45) if baked_n is not None else micro_n
    return np.concatenate([col / 1.18, rough[..., None]], -1).clip(0, 1), nm


def _obtain_blender_bakes():
    """Run Blender Cycles Multires/Cloth bake in-process (if inside Blender) or via headless subprocess."""
    try:
        import bpy  # noqa: F401
        with tempfile.TemporaryDirectory() as td:
            npz = os.path.join(td, "bakes.npz")
            _blender_bake_all(npz)
            return dict(np.load(npz))
    except ImportError:
        if not BLENDER:
            return None
        with tempfile.TemporaryDirectory() as td:
            npz = os.path.join(td, "bakes.npz")
            cmd = [BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "-P", os.path.abspath(__file__), "--", "--bake-only", npz]
            subprocess.check_call(cmd)
            return dict(np.load(npz))


def _encode_ktx2(encoder, keys):
    """Encode Basis ETC1S KTX2 twins from the shipped WebP files (bottom row first so KTX2 flipY=false matches TextureLoader)."""
    from PIL import Image
    albedo_opts = {"isUASTC": False, "qualityLevel": 200, "compressionLevel": 4,
                   "isPerceptual": True, "isSetKTX2SRGBTransferFunc": True}
    normal_opts = {"isUASTC": False, "isNormalMap": True, "qualityLevel": 255, "compressionLevel": 4,
                   "isPerceptual": False, "isSetKTX2SRGBTransferFunc": False}
    encode_js = """
import { readFileSync, writeFileSync } from 'node:fs';
const { encodeToKTX2 } = await import(process.argv[1] + '/dist/node/index.js');
for (const job of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
  const raw = new Uint8Array(readFileSync(job.raw));
  const out = await encodeToKTX2(raw, { ...job.opts, generateMipmap: true,
    imageDecoder: async (b) => ({ data: b, width: job.w, height: job.h }) });
  writeFileSync(job.out, out);
}
"""
    out = {}
    with tempfile.TemporaryDirectory() as td:
        jobs = []
        for k in keys:
            webp = os.path.join(OUT, f"{k}.webp")
            ktx = os.path.join(OUT, f"{k}.ktx2")
            rgba = np.asarray(Image.open(webp).convert("RGBA"))[::-1]
            raw = os.path.join(td, f"{k}.rgba")
            with open(raw, "wb") as rf:
                rf.write(np.ascontiguousarray(rgba).tobytes())
            is_nrm = k.startswith(("skinn_", "fabricn_", "clothn_", "facen_"))
            jobs.append({"key": k, "raw": raw, "out": ktx, "w": int(rgba.shape[1]), "h": int(rgba.shape[0]),
                         "opts": normal_opts if is_nrm else albedo_opts})
        jobs_json = os.path.join(td, "jobs.json")
        with open(jobs_json, "w") as jf:
            json.dump(jobs, jf)
        subprocess.run(["node", "--input-type=module", "-e", encode_js, os.path.abspath(encoder), jobs_json],
                       check=True, stdout=subprocess.DEVNULL)
        for j in jobs:
            out[j["key"]] = {"file": f"{j['key']}.ktx2", "size": [j["w"], j["h"]], "bytes": os.path.getsize(j["out"])}
    return out


def main():
    import argparse
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--bake-only")
    ap.add_argument("--encoder")
    ap.add_argument("--ktx2-only", action="store_true")
    a, _ = ap.parse_known_args(argv)
    if a.bake_only:
        _blender_bake_all(a.bake_only)
        return

    lod_path = os.path.join(OUT, "lod.json")
    if a.ktx2_only:
        assert a.encoder, "--encoder is required with --ktx2-only"
        lod = json.load(open(lod_path))
        keys = [v["file"].removesuffix(".webp") for tier in lod["tiers"].values() for v in tier.values()]
        ktx = _encode_ktx2(a.encoder, keys)
        lod["ktx2"] = {"format": "ktx2 (Basis ETC1S + mipmaps; bottom row first for flipY=false)",
                       "files": ktx, "bytes": sum(v["bytes"] for v in ktx.values())}
        with open(lod_path, "w") as f:
            json.dump(lod, f, indent=1)
            f.write("\n")
        print(json.dumps({"ktx2_bytes": lod["ktx2"]["bytes"], "files": {k: v["bytes"] for k, v in ktx.items()}}))
        return

    os.makedirs(OUT, exist_ok=True)
    bakes = _obtain_blender_bakes()
    assert bakes is not None, "Blender is required to bake high-detail Multires/Cloth normal and AO maps"

    files = {}
    sz, t = 1024, 512  # 1024px skin & cloth maps; 512px/tile (2048x2048 4x4) fabric atlas
    R = region_maps(sz)
    a_im, nm = skin(sz, R, bakes["skin_n"], bakes["skin_ao"])
    files["skin_m"] = dict(file="skin_m.webp", size=[sz, sz], bytes=save(a_im, "skin_m.webp", 78))
    files["skinn_m"] = dict(file="skinn_m.webp", size=[sz, sz], bytes=save(nm, "skinn_m.webp", 84))

    A, N = fabrics(t, bakes["fab_n"], bakes["fab_ao"])
    files["fabric_m"] = dict(file="fabric_m.webp", size=[4 * t, 4 * t], bytes=save(A, "fabric_m.webp", 76))
    files["fabricn_m"] = dict(file="fabricn_m.webp", size=[4 * t, 4 * t], bytes=save(N, "fabricn_m.webp", 82))

    cloth_ao = np.clip(0.74 + 0.26 * bakes["cloth_ao"], 0.0, 1.0)
    cloth_rgba = np.concatenate([cloth_ao, np.full((sz, sz, 1), 0.88)], -1)
    files["cloth_m"] = dict(file="cloth_m.webp", size=[sz, sz], bytes=save(cloth_rgba, "cloth_m.webp", 78))
    files["clothn_m"] = dict(file="clothn_m.webp", size=[sz, sz], bytes=save(bakes["cloth_n"], "clothn_m.webp", 84))

    h = hair(512)
    files["hair_m"] = dict(file="hair_m.webp", size=[512, 512], bytes=save(h, "hair_m.webp", 88))

    face_tier = {}
    for fset in FACE_VARIANTS:
        fa, fn_ = face_tex(1024, bakes[f"face_n_{fset}"], bakes[f"face_ao_{fset}"], variant=fset)
        fk, fnk = f"face_{fset}", f"facen_{fset}"
        files[fk] = face_tier[fk] = dict(file=f"{fk}.webp", size=[1024, 1024], bytes=save(fa, f"{fk}.webp", 78))
        files[fnk] = face_tier[fnk] = dict(file=f"{fnk}.webp", size=[1024, 1024], bytes=save(fn_, f"{fnk}.webp", 84))

    for stem in ("face_f", "facen_f", "face_young_m", "facen_young_m", "face_young_f", "facen_young_f",
                 "face_mid_m", "facen_mid_m", "face_mid_f", "facen_mid_f"):
        for ext in ("webp", "ktx2"):
            sp = os.path.join(OUT, f"{stem}.{ext}")
            if os.path.exists(sp):
                os.remove(sp)

    tiers = {
        "m": {k[:-2]: v for k, v in files.items() if k.endswith("_m") and k not in face_tier},
        "f": face_tier,
    }
    ktx_meta = None
    if a.encoder:
        ktx = _encode_ktx2(a.encoder, list(files.keys()))
        ktx_meta = {"format": "ktx2 (Basis ETC1S + mipmaps; bottom row first for flipY=false)",
                    "files": ktx, "bytes": sum(v["bytes"] for v in ktx.values())}
    lod = {
        "format": "webp (rgba; a = roughness for skin, cloth and fabric, coverage for hair); normals tangent-space, +y up",
        "source": "tools/blender/chars_tex.py: Blender Multires/Cloth Cycles bakes + procedural detail (own work, no third-party images)",
        "fabrics": FABRICS,
        "fabric_grid": [4, 4],
        "tiers": tiers,
        "bytes": {t_id: sum(v["bytes"] for v in tiers[t_id].values()) for t_id in tiers},
        "ktx2": ktx_meta,
    }
    with open(lod_path, "w") as f:
        json.dump(lod, f, indent=1)
        f.write("\n")
    print(json.dumps(lod["bytes"]))


if __name__ == "__main__":
    main()
