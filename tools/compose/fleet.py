"""The kit's everyday vehicles and people, rebuilt from the game's own good models: joins what tools/compose/compose.mjs
posed and reduced into the kit packs, all on one texture sheet per atlas.

  uv run --with numpy --with pillow python tools/compose/fleet.py COMP [--atlas fleet|folk|models] [--dry DIR]

COMP/<name>.json are the composed models at four levels of detail. Each source model gives the
sheet one tile (its own albedo and ORM, scaled down), shared by every asset that uses it; parts with vertex colours use a
white texel. Albedo alpha = how much of the instance's paint a texel takes (material extras paintMap; assets.js, gpu.js):
the body paint of a vehicle is found by its colour and stored as its shading only.
Writes web/assets/game/tex/<atlas>_albedo.webp and _orm.webp, the packs' GLBs with their LOD files and
packs/<pack>.json entries (size, tris, paints, lights, ref); then run tools/ktx2_twins.py fleet folk and tools/regen.py."""
import argparse
import gzip
import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "tools"), str(ROOT / "tools/blender")]
from glb import accessor, read_glb, write_glb  # noqa: E402

GAME = ROOT / "web/assets/game"
SPECS = json.loads((ROOT / "tools/compose/specs.json").read_text())
CELL = 256
SOLID = {"matte": (0.75, 0.0), "gloss": (0.3, 0.05), "metal": (0.38, 0.8)}  # white texels for vertex-coloured parts: roughness, metalness
LEGS = ["#22242a", "#2b3648", "#3a4c68", "#55585c", "#22242a", "#8b8069"]  # trousers of far riders: black, denim, grey, khaki (as drive/riders.js)
LUM = np.array([0.2126, 0.7152, 0.0722])
S2L = lambda x: np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
L2S = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 0, None) ** (1 / 2.4) - 0.055)
hex_lin = lambda h: tuple(float(S2L(np.array(int(h[i:i + 2], 16) / 255))) for i in (1, 3, 5))


def source(src):
    """(json, bin, albedo, orm) of a catalogue model."""
    js, b = read_glb(gzip.decompress((GAME / src).read_bytes()))
    m = js["materials"][0]

    def tex(info):
        v = js["bufferViews"][js["images"][js["textures"][info["index"]].get("source", js["textures"][info["index"]].get("extensions", {}).get("EXT_texture_webp", {}).get("source"))]["bufferView"]]
        return Image.open(io.BytesIO(b[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])).convert("RGB")
    return js, b, tex(m["pbrMetallicRoughness"]["baseColorTexture"]), tex(m["pbrMetallicRoughness"]["metallicRoughnessTexture"])


def body_mask(rgb, hint=None, ref=None):
    """How much each texel shows the body paint (0..1), its shading relative to that paint, and the paint found (hue or
    "white", luminance), which finds the same paint on other parts (ref). rgb: linear."""
    lum = rgb @ [0.2126, 0.7152, 0.0722]
    s = L2S(rgb)
    mx, mn = s.max(-1), s.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1e-3)
    pale = bool(hint) and min(int(hint[i:i + 2], 16) for i in (1, 3, 5)) > 200
    if pale or ref and ref[0] == "white" or not ref and hint is None and np.median(sat) < 0.12:  # white and pale bodies: bright and grey (one that is said to be white: down to its own shadows)
        top = "white"
        m = np.clip((mx - (0.42 if pale else 0.55)) / 0.15, 0, 1) * np.clip((0.2 - sat) / 0.08, 0, 1)
    else:  # the most common saturated hue
        hue = np.arctan2(np.sqrt(3) * (s[..., 1] - s[..., 2]), 2 * s[..., 0] - s[..., 1] - s[..., 2])
        if ref:
            top = ref[0]
        elif hint:
            c = [int(hint[i:i + 2], 16) / 255 for i in (1, 3, 5)]
            top = np.arctan2(np.sqrt(3) * (c[1] - c[2]), 2 * c[0] - c[1] - c[2])
        else:
            h, e = np.histogram(hue[(sat > 0.35) & (mx > 0.12)], 72, (-np.pi, np.pi))
            top = (e[h.argmax()] + e[h.argmax() + 1]) / 2
        d = np.abs((hue - top + np.pi) % (2 * np.pi) - np.pi)
        m = np.clip((0.5 - d) / 0.2, 0, 1) * np.clip((sat - 0.25) / 0.2, 0, 1) * np.clip((mx - 0.08) / 0.08, 0, 1)
    base = ref[1] if ref else max(np.median(lum[m > 0.8]), 1e-3) if (m > 0.8).any() else 1
    return m, np.clip(lum / base, 0, 1.9) ** 0.8 * 0.92, (top, base)


def bleed(rgb):
    """The black gaps between a figure's texture islands filled from the nearest cloth (else they show as specks)."""
    have, out = rgb.sum(-1) > 0.004, rgb.copy()
    for _ in range(24):
        if have.all():
            break
        n, tot = np.zeros(have.shape), np.zeros(rgb.shape)
        for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
            h = np.roll(have, d, ax)
            n += h
            tot += np.roll(out, d, ax) * h[..., None]
        new = ~have & (n > 0)
        out[new] = tot[new] / n[new][:, None]
        have = have | new
    return out


def tile(src, painted, size, hint=None, panes=()):
    """The model's sheet at `size` px: albedo RGBA (alpha = paint), orm RGB, and the body paint found."""
    found = None
    js, b, alb, orm = source(src)
    rgb = S2L(np.asarray(alb, np.float64) / 255)
    if src.startswith("vehicles/"):
        a, src_rgb = np.zeros(rgb.shape[:2]), rgb
        for h in (hint if isinstance(hint, list) else [hint]) if painted else []:  # (two paints: a tractor and its container)
            m, shade, found = body_mask(src_rgb, h)
            mk, row = GAME / "vehicles/paint" / f"{Path(src).name[4:-7]}.webp", None
            if mk.exists() and isinstance(hint, str) and (row := json.loads((mk.parent / "paint.json").read_text()).get(mk.stem)):  # (the very mask the near model wears, and its light: web/js/ext/game/veh_paint.js)
                m = np.asarray(Image.open(mk).convert("L").resize(alb.size, Image.BILINEAR), np.float64) / 255
                shade = src_rgb @ LUM / (np.array(row["base"]) @ LUM)
            rgb = rgb * (1 - m[..., None]) + np.clip(shade, 0, 1)[..., None] * m[..., None]
            a = np.maximum(a, m)
        if panes:  # glass is dark and grey, never paint, a pillar of the source car's colour or a white reflection
            mk = Image.new("L", alb.size)
            for t in panes:
                ImageDraw.Draw(mk).polygon([(u * alb.width, v * alb.height) for u, v in t], 255)
            g = np.asarray(mk)[..., None] > 0
            dark = np.minimum(src_rgb @ [0.2126, 0.7152, 0.0722], 0.2)[..., None] * [0.86, 0.96, 1.0]
            rgb, a = np.where(g, dark, rgb), np.where(g[..., 0], 0, a)
    else:
        rgb = bleed(rgb)
        # a figure: alpha 1 (its other corners are white and unpainted); its top becomes its shading, tinted by the paint
        a = np.ones(rgb.shape[:2])
        if painted:
            at = js["meshes"][0]["primitives"][0]
            uv, col, idx = (accessor(js, b, at["attributes"][k]) if k != "i" else accessor(js, b, at["indices"]) for k in ("TEXCOORD_0", "COLOR_0", "i"))
            w, h = alb.size
            mk, other = Image.new("L", (w, h)), Image.new("L", (w, h))
            d = [ImageDraw.Draw(other), ImageDraw.Draw(mk)]
            for i in range(0, len(idx), 3):
                t = [idx[i + k][0] for k in range(3)]
                d[round(col[t[0]][3] * 16) & 3 == 1].polygon([(uv[j][0] * w, uv[j][1] * h) for j in t], 255)
            for _ in range(4):  # (and the gaps between its islands, which coarser levels sample)
                mk = mk.filter(ImageFilter.MaxFilter(9))
            top = np.asarray(mk, np.float64)[..., None] / 255 * (np.asarray(other.filter(ImageFilter.MaxFilter(3)))[..., None] == 0)
            lum = rgb @ [0.2126, 0.7152, 0.0722]
            mean = lum[top[..., 0] > 0.5].mean() if (top > 0.5).any() else 1
            rgb = rgb * (1 - top) + np.clip(lum / mean * 0.85, 0, 1)[..., None] * top
    lin = np.concatenate([rgb, a[..., None]], -1).astype(np.float32)
    k = lin.shape[0] // size
    lin = lin[:k * size, :k * size].reshape(size, k, size, k, 4).mean((1, 3)) if lin.shape[0] == k * size else np.stack(
        [np.asarray(Image.fromarray(lin[..., c]).resize((size, size), Image.BOX)) for c in range(4)], -1)
    out = np.concatenate([L2S(lin[..., :3]), lin[..., 3:]], -1)
    return (np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), np.asarray(orm.resize((size, size), Image.BOX)), found


def layout(keys):
    """{key: (x, y, size)} in cells of a sheet, big tiles first, and the sheet's size: the smallest box."""
    order = sorted(keys, key=lambda k: (-keys[k], k))
    for w, h in [(4, 2), (4, 4), (8, 4), (8, 8), (16, 8), (16, 9), (16, 10), (16, 12), (16, 16)]:
        used, out = np.zeros((h, w), bool), {}
        used[h - 1, w - 1] = True  # (the white texels)
        for k in order:
            s = keys[k] // CELL
            spot = next(((x, y) for y in range(0, h - s + 1, s) for x in range(0, w - s + 1, s) if not used[y:y + s, x:x + s].any()), None)
            if not spot:
                break
            used[spot[1]:spot[1] + s, spot[0]:spot[0] + s] = True
            out[k] = (*spot, s)
        else:
            return out, (w * CELL, h * CELL)
    raise SystemExit("fleet: the sheet is full")


def build(comp, atlas):
    """(sheet albedo, orm, {asset: record}) of every asset of the atlas that has a composed file."""
    if atlas == "models":  # (made by rule: compose.mjs tells how each was)
        SPECS["assets"].update({f.stem: json.loads(f.read_text())["spec"] for f in comp.glob("*_*.json") if f.name[:3] in ("st_", "pk_") or f.name[:4] == "add_"})
    specs = {n: s for n, s in SPECS["assets"].items() if s.get("atlas", "fleet") == atlas}
    data, keys, hints, panes = {}, {}, {}, {}
    # ponytail: the light riders (compose.mjs) have colours, no picture; the tiles of the older ones stay on the sheet so that it keeps its bytes. Take this line out when the sheet is next made anew.
    keys.update({(f"chars/people-{p['char']}.glb.gz", True): SPECS["tiles"]["char"] for s in specs.values() for p in s["parts"] if p.get("light")})
    hints.update(dict.fromkeys(keys))
    for n, s in specs.items():
        d = data[n] = json.loads((comp / f"{n}.json").read_text())
        for g in (g for lv in d["levels"] for g in lv):
            if g["sheet"]:
                part = next(p for p in s["parts"] if (p.get("char") if g["char"] else p.get("veh")) and (g["char"] or g["sheet"].endswith(f"veh-{p['veh']}.glb.gz")) and (not g["char"] or p["char"] == g["char"]))
                paint = part.get("paint", not s.get("plain", False)) or bool(part.get("shirt"))
                g["key"], g["part"] = (g["sheet"], bool(paint)), part
                hints[g["key"]] = part.get("body")
                if g["veh"]:
                    panes[g["key"]] = d["panes"]
                keys[g["key"]] = max(keys.get(g["key"], 0), part.get("tile", SPECS["tiles"]["char" if g["char"] else "veh"]))
    spots, (W, H) = layout(keys)
    alb, orm = np.zeros((H, W, 4), np.uint8), np.zeros((H, W, 3), np.uint8)
    found = {}
    for k, (x, y, s) in spots.items():
        a, o, found[k[0]] = tile(*k, s * CELL, hints[k], panes.get(k, ()))
        alb[y * CELL:(y + s) * CELL, x * CELL:(x + s) * CELL] = a
        orm[y * CELL:(y + s) * CELL, x * CELL:(x + s) * CELL] = o
    x0, y0, step, white = W - CELL, H - CELL, CELL // 4, {}
    alb[y0:, x0:] = 255
    for i, (m, (r, me)) in enumerate(SOLID.items()):
        orm[y0:, x0 + i * step:x0 + (i + 1) * step] = (255, round(r * 255), round(me * 255))
        white[m] = ((x0 + (i + 0.5) * step) / W, (y0 + CELL / 2) / H)
    recs = [{}, {}, {}, {}]  # LOD0..3
    for n, level, lv, out in ((n, k, lv, out) for n, d in data.items() for k, (lv, out) in enumerate(zip(d["levels"], recs))):
        loops, uvs, tris = [], [], []
        for g in lv:
            o, nv = len(loops), len(g["pos"]) // 3
            part = g.get("part") or next((p for p in specs[n]["parts"] if p.get("char") == g["char"]), {}) if g.get("char") or g["sheet"] else g.get("part") or {}
            paint = part.get("paint", not specs[n].get("plain", False))
            if not g["sheet"] and g.get("veh"):  # its fenders, forks and rims in vertex colours: the body's paint found the same way
                ref = next((found.get(q["sheet"]) for q in lv if q["sheet"] and q["veh"]), None)
                rgb, body = np.array(g["col"], float).reshape(-1, 3), next((p.get("body") for p in specs[n]["parts"] if p.get("veh")), None)
                m, shade, _ = body_mask(rgb, ref=ref) if paint and ref and not g["wheel"] else (np.zeros(nv), None, None)
                if paint and ref and ref[0] == "white" and body:  # (as bright and as warm as its own white: chrome is bluish; as veh_paint.js)
                    own = np.array(hex_lin(body))
                    m, shade = (rgb[:, 0] > 0.6 * own[0]) & (np.abs(rgb[:, 2] / np.maximum(rgb[:, 0], 1e-3) - own[2] / own[0]) < 0.04) if not g["wheel"] else np.zeros(nv), rgb @ LUM / (own @ LUM)
                g["tint"] = [1 if x > 0.5 else 0 for x in m]
                g["col"] = [q for i in range(nv) for q in ([float(min(1, shade[i]))] * 3 if m[i] > 0.5 else rgb[i])]
            shirt = hex_lin(part["shirt"]) if part.get("shirt") else None
            for i in range(nv):
                t = g["tint"][i]
                if g["sheet"]:
                    x, y, s = spots[g["key"]]
                    e = 0.5 / (s * CELL)
                    u, v = (min(1 - e, max(e, q)) for q in g["uv"][i * 2:i * 2 + 2])
                    uvs.append(((x + u * s) * CELL / W, (y + v * s) * CELL / H))
                    top = g["char"] and round(t) == 1
                    c = shirt if top and shirt else (1, 1, 1)
                    if g["char"] and level > 1:  # far figures: the sheet's colour at each corner (their islands are too coarse to sample)
                        q = alb[min(H - 1, int(uvs[-1][1] * H)), min(W - 1, int(uvs[-1][0] * W)), :3] / 255
                        c, uvs[-1] = [a * float(b) for a, b in zip(c, S2L(q))], white["matte"]
                    if g["char"]:
                        t = part.get("tint", 2) if top and paint and not shirt else 0
                    else:  # (paint B: what lies behind the cab)
                        t = 0 if not paint or t < 0.5 else 2 if g["pos"][i * 3 + 2] < part.get("split", -99) else 1
                else:
                    uvs.append(white[g.get("mat", "matte")])
                    c = g["col"][i * 3:i * 3 + 3]
                    if g.get("person"):  # (a shirt in the instance's second paint, the legs in a cloth of the street)
                        c, t = ([a * b for a, b in zip(c, hex_lin(LEGS[sum(map(ord, n)) % len(LEGS)]))] if round(t) == 2 else c), 2 if round(t) == 1 else 0
                    else:
                        t = t if g.get("load") or (g.get("veh") and paint) else 0
                loops.append((g["pos"][i * 3:i * 3 + 3], g["nrm"][i * 3:i * 3 + 3], (*c, t / 2)))
            tris += [tuple(o + j for j in g["idx"][i:i + 3]) for i in range(0, len(g["idx"]), 3)]
        if not tris:
            continue  # (a level this asset does without: compose.mjs "far")
        out[n] = {"name": n, "loops": loops, "tris": tris, "material": 0,
                   "attrs": {"TEXCOORD_0": {"componentType": 5123, "normalized": True, "type": "VEC2", "values": uvs}}}
    return alb, orm, recs


def material(atlas):
    """glb.write_glb's materials, textures and images for a sheet."""
    return ([{"name": atlas, "doubleSided": True, "extras": {"paintMap": True}, "pbrMetallicRoughness": {
        "baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 1}}, "occlusionTexture": {"index": 1}}],
        [{"source": 0, "sampler": 0}, {"source": 1, "sampler": 0}],
        [{"uri": f"tex/{atlas}_albedo.webp", "mimeType": "image/webp"}, {"uri": f"tex/{atlas}_orm.webp", "mimeType": "image/webp"}],
        [{"wrapS": 33071, "wrapT": 33071, "magFilter": 9729, "minFilter": 9987}])


def bounds(rec):
    p = np.array([l[0] for l in rec["loops"]])
    lo, hi = p.min(0), p.max(0)
    return [round(float(x), 3) for x in lo], [round(float(x), 2) for x in hi - lo]


def graft(js, b, new, nb):
    """The pack (js, b) with the meshes of the GLB (new, nb) in place of its own of the same names (or added); the rest stays byte
    for byte, and what nothing uses any more is dropped. Returns (json, binary)."""
    names = {n["name"] for n in new["nodes"]}
    at = {n["name"]: i for i, n in enumerate(new["nodes"])}
    out = {**js, **{k: [] for k in ("nodes", "meshes", "accessors", "bufferViews", "materials", "textures", "images", "samplers")}}
    data, memo = bytearray(), {}

    def take(src, sb, kind, i):
        key = (id(src), kind, i)
        if key in memo:
            return memo[key]
        o = json.loads(json.dumps(src[kind][i]))
        if kind == "bufferViews":
            raw = sb[o.get("byteOffset", 0):o.get("byteOffset", 0) + o["byteLength"]]
            o["byteOffset"] = len(data)
            data.extend(raw + bytes(-len(raw) % 4))
        for k, to in (("bufferView", "bufferViews"), ("source", "images"), ("sampler", "samplers")):
            if k in o:
                o[k] = take(src, sb, to, o[k])
        if kind == "materials":
            stack = [o]
            while stack:
                for k, v in stack.pop().items():
                    if isinstance(v, dict):
                        if k.endswith("Texture"):
                            v["index"] = take(src, sb, "textures", v["index"])
                        stack.append(v)
        if kind == "meshes":
            for p in o["primitives"]:
                p["indices"] = take(src, sb, "accessors", p["indices"])
                p["attributes"] = {k: take(src, sb, "accessors", v) for k, v in p["attributes"].items()}
                if "material" in p:
                    p["material"] = take(src, sb, "materials", p["material"])
        memo[key] = len(out[kind])
        out[kind].append(o)
        return memo[key]

    for node in js["nodes"] + [n for n in new["nodes"] if n["name"] not in {m["name"] for m in js["nodes"]}]:
        src, sb, n = (new, nb, new["nodes"][at[node["name"]]]) if node["name"] in names else (js, b, node)
        out["nodes"].append({**n, "mesh": take(src, sb, "meshes", n["mesh"])})
    out["buffers"] = [{"byteLength": len(data)}]
    out["scenes"] = [{**js["scenes"][0], "nodes": list(range(len(out["nodes"])))}]
    return {k: v for k, v in out.items() if v != []}, bytes(data)


def swap(pack, levels, atlas):
    """Put the composed assets into web/assets/game/<pack>.glb.gz and its lod/<pack>-l1..3 in place of the old ones, with
    their manifest entries; the pack's other assets stay as they are."""
    pj = GAME / f"packs/{pack}.json"
    if pack == "fleet":  # (made anew each time: only what the streets' list names)
        what = {"st_": "the model {} as it is seen from afar", "pk_": "the model {} as it is seen from afar, on its stand", "add": "put on a far vehicle (street/fleet.js)"}
        man = {"pack": {"file": "fleet.glb.gz", "bytes": 0, "glb_bytes": 0, "assets": list(levels[0])},
               "assets": {n: {"pack": pack, "note": what[n[:3]].format(n[3:]), **{k: v for k, v in SPECS["assets"][n].items() if k in ("seat2", "colours")}} for n in levels[0]},
               "lod": {n: {"pack": pack, "kind": "kit", "class": "vehicle", "radius": 0, "lods": []} for n in levels[0]}}
    else:
        man = json.loads(pj.read_text())
    for lv, recs in enumerate(levels):
        f = GAME / (f"lod/{pack}-l{lv}.glb.gz" if lv else f"{pack}.glb.gz")
        if not recs:
            continue
        ours = []
        for n, rec in recs.items():
            a, spec = man["assets"][n], SPECS["assets"][n]
            if not lv:
                lo, size = bounds(rec)
                for v in (a.get("lights") or {}).values():  # the lamps keep their place on the body
                    for p in v:
                        p[:] = [round(lo[i] + (p[i] - a["min"][i]) / max(a["size"][i], 1e-3) * size[i], 3) for i in range(3)]
                a.pop("pbr", None)
                a.update(size=size, min=lo, tint=sorted({round(q[2][3] * 2) for q in rec["loops"]} - {0}), note=spec.get("note", a["note"]), ref=[p.get("veh") or p.get("char") for p in spec["parts"]])
                if spec["parts"] and spec["parts"][0].get("scale"):
                    a["ref_scale"] = spec["parts"][0]["scale"]
                P = np.array([q[0] for q in rec["loops"]])
                man["lod"][n]["radius"] = round(float(np.linalg.norm(P - (P.min(0) + P.max(0)) / 2, axis=1).max()), 3)
            ours.append({**rec, "size": a["size"], "min": a["min"], "tint": a["tint"], "note": a["note"]})
        tmp = f.with_suffix(".tmp")
        new = read_glb(write_glb(ours, tmp, None, *material(atlas)))
        js, b = new if pack == "fleet" else graft(*read_glb(gzip.decompress(f.read_bytes())), *new)
        tmp.unlink()
        text = json.dumps(js, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        body = struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(b), 0x004E4942) + b
        raw = struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body
        f.write_bytes(gzip.compress(raw, 9, mtime=0))
        for r in ours:
            lods = man["lod"][r["name"]]["lods"]
            if lv not in {q["level"] for q in lods}:  # (the old model was too light for this level)
                lods.append({"level": lv, "file": f"{'lod/' if lv else ''}{f.name}", "screen": [0.25, 0.1, 0.04, 0][lv]})
            for q in lods:
                if q["level"] == lv:
                    q.update(verts=r["verts"], tris=r["tri_count"])
            if not lv:
                man["assets"][r["name"]].update(verts=r["verts"], tris=r["tri_count"])
        for n in man["assets"]:
            for q in man["lod"].get(n, {}).get("lods", []):
                if q["level"] == lv:
                    q["bytes"] = f.stat().st_size
        if not lv:
            man["pack"].update(bytes=f.stat().st_size, glb_bytes=len(raw))
        print(f.name, f.stat().st_size, "B")
    pj.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")


def small(tex, atlas):
    """The sheet at a quarter of its side: what a phone draws its map's figures from (assets.js), a few points large; the full one took it 50 to 90 MB."""
    a = np.asarray(Image.open(tex / f"{atlas}_albedo.webp").convert("RGBA"), np.float32)
    a = a.reshape(a.shape[0] // 4, 4, a.shape[1] // 4, 4, 4).mean((1, 3))  # (channel by channel: the alpha is no transparency)
    Image.fromarray((a + 0.5).astype(np.uint8)).save(tex / f"{atlas}_albedo-s.webp", quality=66, alpha_quality=50, method=6, exact=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("comp", type=Path)
    ap.add_argument("--atlas", default="fleet")
    ap.add_argument("--dry", type=Path, help="write the sheet and the records here, leave the packs alone")
    a = ap.parse_args()
    alb, orm, recs = build(a.comp, a.atlas)
    tex = a.dry or GAME / "tex"
    tex.mkdir(exist_ok=True, parents=True)
    Image.fromarray(alb).save(tex / f"{a.atlas}_albedo.webp", quality=88, alpha_quality=90, method=6, exact=True)
    Image.fromarray(orm).resize((orm.shape[1] // 2, orm.shape[0] // 2), Image.BOX).save(tex / f"{a.atlas}_orm.webp", quality=85, method=6)
    small(tex, a.atlas)
    print("sheet", alb.shape, {f.name: f.stat().st_size for f in tex.glob(f"{a.atlas}_*.webp")})
    if a.dry:
        import pickle
        (a.dry / "recs.pkl").write_bytes(pickle.dumps(recs))
        return
    for pack in sorted({SPECS["assets"][n]["pack"] for n in recs[0]}):
        swap(pack, [{n: r for n, r in lv.items() if SPECS["assets"][n]["pack"] == pack} for lv in recs], a.atlas)


if __name__ == "__main__":
    main()
