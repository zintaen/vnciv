"""Impostors for the kit's plants (run inside Blender by tools/blender/lod.py): each tall leaf-card model's last LOD level
becomes two crossed billboard cards (one in the x-y plane seen from +z, one in the z-y plane seen from +x), each
textured with an orthographic render of the full model from that side (its vertex colours with the baked AO × the
foliage atlas, unlit, alpha-cut; tinted parts stay white: the texel's alpha carries the tint code, 0.6 / 0.8 / 1.0, and
assets.js multiplies the instance paints in) packed into one small atlas per pack (DIR/<pack>-imp.png; tools/lod.py writes it as
web/assets/game/lod/<pack>-imp.webp). The cards' node extras name that texture ("impostor"), so assets.js gives them
its foliage material with that map instead of the leaf atlas; normals lean up so the sun lights them like a crown."""
import math
import os

import bpy
import numpy as np

TILE_H = 256  # px per tile height (the tallest side); width by the view's aspect
ATLAS_W = 1024


def _mesh(rec):
    """A Blender object of a kit record (three space → Blender: x, -z, y), with its UVs (v flipped) and corner colours."""
    me = bpy.data.meshes.new(rec["name"] + "_imp")
    me.from_pydata([(p[0], -p[2], p[1]) for p in rec["pos"]], [], [tuple(rec["idx"][k:k + 3]) for k in range(0, len(rec["idx"]), 3)])
    uvl, col = me.uv_layers.new(name="UV"), me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    tcol = me.color_attributes.new("Tint", "FLOAT_COLOR", "CORNER")
    uv = rec["attrs"]["TEXCOORD_0"]["values"]
    for li, lp in enumerate(me.loops):
        u, v = uv[lp.vertex_index]
        uvl.data[li].uv = (u, 1 - v)
        r, g, b, t = rec["rgba"][lp.vertex_index]
        col.data[li].color = (r, g, b, 1)
        tcol.data[li].color = (t, t, t, 1)  # (tint code / 2)
    ob = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _material(atlas, layer="Col"):
    """Unlit: the atlas × the corner colours (layer "Col", tint-neutral: tinted parts are white × AO), or the tint code
    (layer "Tint"), alpha-cut by the atlas."""
    m = bpy.data.materials.new("imp")
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(atlas)
    tex.image.colorspace_settings.name = "Non-Color"  # (values as they are, like the game's map)
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = layer
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type, mul.blend_type = "RGBA", "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(tex.outputs["Color"], mul.inputs[6])
    if layer != "Col":
        mul.inputs["Factor"].default_value = 0.0  # (the code as it is)
        nt.links.new(vc.outputs["Color"], mul.inputs[6])
    nt.links.new(vc.outputs["Color"], mul.inputs[7])
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(mul.outputs[2], em.inputs["Color"])
    gt = nt.nodes.new("ShaderNodeMath")
    gt.operation = "GREATER_THAN"
    gt.inputs[1].default_value = 0.45
    nt.links.new(tex.outputs["Alpha"], gt.inputs[0])
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(gt.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return m


def _render(ob, view, lo, hi, w, h, path):
    """Orthographic render of ob from +z (view 0) or +x (view 1) of three space, framing lo..hi (three space)."""
    S = bpy.context.scene
    cam = S.camera
    cx, cy, cz = [(lo[i] + hi[i]) / 2 for i in range(3)]
    d = 2 * max(hi[i] - lo[i] for i in range(3)) + 10
    if view == 0:  # three +z = Blender -y: at -y looking +y
        cam.location, cam.rotation_euler = (cx, -(cz + d), cy), (math.pi / 2, 0, 0)
        span = hi[0] - lo[0]
    else:  # three +x: at +x looking -x (image right = three -z)
        cam.location, cam.rotation_euler = (cx + d, -cz, cy), (math.pi / 2, 0, math.pi / 2)
        span = hi[2] - lo[2]
    cam.data.ortho_scale = max(span, hi[1] - lo[1])
    cam.data.clip_end = 4 * d
    S.render.resolution_x, S.render.resolution_y = w, h
    S.render.filepath = path
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path)
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]  # top row first
    bpy.data.images.remove(im)
    return px


def _bleed(img):
    rgb, al = img[..., :3].copy(), img[..., 3]
    known = al > 0.02
    for _ in range(8):
        acc, cnt = np.zeros_like(rgb), np.zeros(al.shape, np.float32)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            k = np.roll(known, (dy, dx), (0, 1))
            acc += np.roll(rgb, (dy, dx), (0, 1)) * k[..., None]
            cnt += k
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        known |= grow
    if known.any():
        rgb[~known] = rgb[al > 0.02].mean(0) if (al > 0.02).any() else 0.5
    return np.dstack([rgb, al])


def bake(recs, atlas, png, tex):
    """→ the impostor records (write_glb), one per rec; writes the pack's impostor atlas to png."""
    S = bpy.context.scene
    S.render.engine = "BLENDER_EEVEE"
    S.render.film_transparent = True
    S.view_settings.view_transform = "Raw"
    S.render.image_settings.file_format = "PNG"
    S.render.image_settings.color_mode = "RGBA"
    try:
        S.eevee.taa_render_samples = 16
    except AttributeError:
        pass
    cam = bpy.data.objects.new("imp_cam", bpy.data.cameras.new("imp_cam"))
    cam.data.type = "ORTHO"
    S.collection.objects.link(cam)
    S.camera = cam
    mat, tmat = _material(atlas), _material(atlas, "Tint")
    tiles, x, y, rowh = [], 0, 0, 0
    jobs = []
    for rec in recs:
        lo = [min(p[i] for p in rec["pos"]) for i in range(3)]
        hi = [max(p[i] for p in rec["pos"]) for i in range(3)]
        for view in (0, 1):
            span = hi[0] - lo[0] if view == 0 else hi[2] - lo[2]
            H = hi[1] - lo[1]
            s = TILE_H / max(span, H)
            w, h = max(16, int(math.ceil(span * s))), max(16, int(math.ceil(H * s)))
            if x + w > ATLAS_W:
                x, y, rowh = 0, y + rowh, 0
            jobs.append((rec, view, lo, hi, w, h, x, y))
            x, rowh = x + w, max(rowh, h)
    AH = 1 << max(4, (y + rowh - 1).bit_length())
    atlas_px = np.zeros((AH, ATLAS_W, 4), np.float32)
    obs = {}
    for rec, view, lo, hi, w, h, x0, y0 in jobs:
        ob = obs.get(rec["name"])
        if ob is None:
            ob = obs[rec["name"]] = _mesh(rec)
            ob.data.materials.append(mat)
        for o in S.objects:  # (lod.py's own working objects too)
            o.hide_render = o is not ob and o.type == "MESH"
        ob.data.materials[0] = mat
        c = _render(ob, view, lo, hi, w, h, png + f".{rec['name']}.{view}.png")
        ob.data.materials[0] = tmat
        t = _render(ob, view, lo, hi, w, h, png + f".{rec['name']}.{view}.t.png")
        code = np.clip(np.round(t[..., 0] * 2), 0, 2)
        c[..., 3] = np.where(c[..., 3] > 0.45, 0.6 + 0.2 * code, 0.0)  # (alpha = the tint code: assets.js KIT_IMP)
        atlas_px[y0:y0 + h, x0:x0 + w] = c
        os.remove(png + f".{rec['name']}.{view}.png")
        os.remove(png + f".{rec['name']}.{view}.t.png")
    atlas_px = _bleed(atlas_px)
    im = bpy.data.images.new("imp_atlas", ATLAS_W, AH, alpha=True)
    im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(atlas_px[::-1].ravel())
    im.filepath_raw, im.file_format = png, "PNG"
    im.save()
    out = []
    for rec in recs:
        lo = [min(p[i] for p in rec["pos"]) for i in range(3)]
        hi = [max(p[i] for p in rec["pos"]) for i in range(3)]
        cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
        col = (1.0, 1.0, 1.0, 0.0)  # (paints per texel: the atlas alpha)
        loops, tris, uvs, wind = [], [], [], []
        for rec2, view, lo2, hi2, w, h, x0, y0 in jobs:
            if rec2 is not rec:
                continue
            u0, u1, v0, v1 = (x0 + 0.5) / ATLAS_W, (x0 + w - 0.5) / ATLAS_W, (y0 + 0.5) / AH, (y0 + h - 0.5) / AH
            if view == 0:  # x-y plane at z = cz, facing +z; u with +x
                P = [(lo[0], lo[1], cz), (hi[0], lo[1], cz), (hi[0], hi[1], cz), (lo[0], hi[1], cz)]
                n = (0.0, 0.92, 0.39)
            else:  # z-y plane at x = cx, facing +x; u with -z
                P = [(cx, lo[1], hi[2]), (cx, lo[1], lo[2]), (cx, hi[1], lo[2]), (cx, hi[1], hi[2])]
                n = (0.39, 0.92, 0.0)
            UV = [(u0, v1), (u1, v1), (u1, v0), (u0, v0)]
            o = len(loops)
            for p, t in zip(P, UV):
                loops.append((p, n, col))
                uvs.append(t)
                wind.append((min(1.0, max(0.0, p[1] / max(hi[1], 0.3))) ** 2 * min(1.0, 0.15 + hi[1] / 25), 0.0))
            tris += [(o, o + 1, o + 2), (o, o + 2, o + 3)]
        r = {"name": rec["name"], "loops": loops, "tris": tris, "impostor": tex,
             "attrs": {"TEXCOORD_0": {"componentType": 5123, "normalized": True, "type": "VEC2", "values": uvs},
                       "_WIND": {"componentType": 5121, "normalized": True, "type": "VEC2", "values": wind}}}
        r.update({k: rec["extras"][k] for k in ("size", "min", "tint", "note") if k in rec["extras"]})
        out.append(r)
    return out
