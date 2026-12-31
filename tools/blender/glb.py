"""A minimal GLB writer (and reader) for the asset kit: one node + mesh per asset, KHR_mesh_quantization (positions
int16 with the node's translation/scale, normals int8, COLOR_0 uint8 RGBA: rgb = colour with baked AO, alpha = tint
code / 2), uint16/uint32 indices; supports single-primitive legacy records (no materials/textures), multi-primitive
meshes (primitives[] with material index), and PBR materials/textures/images/samplers (external URI or embedded bytes,
TEXCOORD_0, TANGENT, _RM, _WIND). Plain Python (also runs outside Blender)."""
import json
import struct

SHORT, BYTE, UBYTE, USHORT, UINT, FLOAT = 5122, 5120, 5121, 5123, 5125, 5126


def _pad(b, ch=b"\0"):
    return b + ch * (-len(b) % 4)


def _quant(v, meta):
    """A float tuple -> the accessor's component values (normalized integers scaled; floats kept)."""
    ct, s = meta["componentType"], _NORM.get(meta["componentType"]) if meta.get("normalized") else None
    if ct == FLOAT:
        return tuple(float(x) for x in v)
    lo = -s if ct in (SHORT, BYTE) else 0
    return tuple(max(lo, min(s, round(x * s))) if s else round(x) for x in v)


def write_glb(records, path, extras=None, materials=None, textures=None, images=None, samplers=None):
    """records: [{name, loops: [(pos, nrm, rgba)...], tris: [(a, b, c)...], attrs?: {NAME: {componentType, normalized,
    type, values: [per loop]}}, primitives?: [{tris, material?, loops?, attrs?}], material?: int, ...extras}] -> bytes
    written to path. attrs: extra vertex attributes kept as they were read (e.g. "_RM", "TEXCOORD_0", "TANGENT", "_WIND")."""
    bin_, views, accs, meshes, nodes = bytearray(), [], [], [], []

    def view(data, stride=None, target=None):
        off = len(bin_)
        bin_.extend(_pad(bytes(data)))
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if stride:
            v["byteStride"] = stride
        if target:
            v["target"] = target
        views.append(v)
        return len(views) - 1

    def pack_vertices(loops, attrs, ctr, half):
        index_of, P, N, Cc, remap = {}, [], [], [], []
        X = {k: [] for k in attrs}
        for li, (pos, nrm, rgba) in enumerate(loops):
            q = tuple(max(-32767, min(32767, round((pos[i] - ctr[i]) / half[i] * 32767))) for i in range(3))
            n = tuple(max(-127, min(127, round(c * 127))) for c in nrm)
            c = tuple(max(0, min(255, round(x * 255))) for x in rgba)
            xs = tuple(_quant(a["values"][li], a) for a in attrs.values())
            k = (q, n, c, xs)
            if k not in index_of:
                index_of[k] = len(P)
                P.append(q)
                N.append(n)
                Cc.append(c)
                for name, v in zip(X, xs):
                    X[name].append(v)
            remap.append(index_of[k])
        pv = view(b"".join(struct.pack("<hhhh", *q, 0) for q in P), 8, 34962)
        nv = view(b"".join(struct.pack("<bbbb", *n, 0) for n in N), 4, 34962)
        cv = view(b"".join(struct.pack("<BBBB", *c) for c in Cc), 4, 34962)
        a0 = len(accs)
        accs.extend([
            {"bufferView": pv, "componentType": SHORT, "count": len(P), "type": "VEC3",
             "min": [min(q[i] for q in P) for i in range(3)], "max": [max(q[i] for q in P) for i in range(3)]},
            {"bufferView": nv, "componentType": BYTE, "normalized": True, "count": len(N), "type": "VEC3"},
            {"bufferView": cv, "componentType": UBYTE, "normalized": True, "count": len(Cc), "type": "VEC4"},
        ])
        attributes = {"POSITION": a0, "NORMAL": a0 + 1, "COLOR_0": a0 + 2}
        for name, vals in X.items():
            m = attrs[name]
            f = _FMT[m["componentType"]]
            el = struct.calcsize(f) * _WIDTH[m["type"]]
            stride = el + (-el % 4)  # (vertex attribute elements start on 4-byte boundaries)
            raw = b"".join(struct.pack(f"<{len(v)}{f}", *v) + b"\0" * (stride - el) for v in vals)
            accs.append({"bufferView": view(raw, stride, 34962), "componentType": m["componentType"], "count": len(vals),
                         "type": m["type"], **({"normalized": True} if m.get("normalized") else {})})
            attributes[name] = len(accs) - 1
        return attributes, remap, len(P)

    def pack_indices(tris, remap):
        idx = [remap[i] for t in tris for i in t]
        big = bool(remap) and max(idx, default=0) > 65535
        iv = view(struct.pack(f"<{len(idx)}{'I' if big else 'H'}", *idx), None, 34963)
        accs.append({"bufferView": iv, "componentType": UINT if big else USHORT, "count": len(idx), "type": "SCALAR"})
        return len(accs) - 1, len(idx) // 3

    for r in records:
        prims_spec = r.get("primitives")
        if prims_spec and "loops" not in r:
            all_loops = [p for pr in prims_spec for p in pr["loops"]]
        else:
            all_loops = r["loops"]
        lo = [min(p[0][i] for p in all_loops) for i in range(3)]
        hi = [max(p[0][i] for p in all_loops) for i in range(3)]
        ctr = [(lo[i] + hi[i]) / 2 for i in range(3)]
        half = [max((hi[i] - lo[i]) / 2, 1e-4) for i in range(3)]

        if prims_spec and "loops" not in r:
            # Independent attribute streams per primitive
            mesh_prims = []
            tot_verts = tot_tris = 0
            for pr in prims_spec:
                pr_attrs = dict(pr.get("attrs") or {})
                if pr.get("rm") and "_RM" not in pr_attrs:
                    pr_attrs["_RM"] = {"componentType": UBYTE, "normalized": True, "type": "VEC2", "values": pr["rm"]}
                if pr.get("lamp") and "_LAMP" not in pr_attrs:
                    pr_attrs["_LAMP"] = {"componentType": UBYTE, "normalized": True, "type": "SCALAR",
                                         "values": [(c / 4.0,) if not isinstance(c, (tuple, list)) else c for c in pr["lamp"]]}
                attrs_out, remap, nv = pack_vertices(pr["loops"], pr_attrs, ctr, half)
                idx_acc, nt = pack_indices(pr["tris"], remap)
                gp = {"attributes": attrs_out, "indices": idx_acc}
                if pr.get("material") is not None:
                    gp["material"] = int(pr["material"])
                mesh_prims.append(gp)
                tot_verts += nv
                tot_tris += nt
        else:
            # Shared vertex pool (single primitive or multi-primitive sharing loops + attrs)
            if r.get("rm") and "attrs" not in r:  # culture3d PBR inputs (vnkit_lib): _RM = (roughness, metalness) uint8
                r["attrs"] = {"_RM": {"componentType": UBYTE, "normalized": True, "type": "VEC2", "values": r["rm"]}}
            if r.get("lamp"):
                r.setdefault("attrs", {})
                if "_LAMP" not in r["attrs"]:
                    r["attrs"]["_LAMP"] = {"componentType": UBYTE, "normalized": True, "type": "SCALAR",
                                           "values": [(c / 4.0,) if not isinstance(c, (tuple, list)) else c for c in r["lamp"]]}
            attrs_out, remap, tot_verts = pack_vertices(r["loops"], r.get("attrs", {}), ctr, half)
            if prims_spec:
                mesh_prims = []
                tot_tris = 0
                for pr in prims_spec:
                    idx_acc, nt = pack_indices(pr["tris"], remap)
                    gp = {"attributes": attrs_out, "indices": idx_acc}
                    if pr.get("material") is not None:
                        gp["material"] = int(pr["material"])
                    mesh_prims.append(gp)
                    tot_tris += nt
            else:
                idx_acc, tot_tris = pack_indices(r["tris"], remap)
                gp = {"attributes": attrs_out, "indices": idx_acc}
                if r.get("material") is not None:
                    gp["material"] = int(r["material"])
                mesh_prims = [gp]

        meshes.append({"name": r["name"], "primitives": mesh_prims})
        nodes.append({"name": r["name"], "mesh": len(meshes) - 1, "translation": ctr, "scale": [h / 32767 for h in half],
                      "extras": {k: r[k] for k in ("size", "min", "tint", "note", "rail", "hide", "impostor", "ref", "measured", "part", "hangs", "pieces", "piece", "kg") if r.get(k) not in (None, "")}})
        r["verts"], r["tri_count"] = tot_verts, tot_tris
        r["_half"] = [h / 32767 for h in half]
    for i, r in enumerate(records):  # docs/MODEL_STANDARD.md: what it is as a body, empty nodes under it (they undo its node's scale)
        k = r.pop("_half")
        for s in r.get("shapes") or ():
            at = s.get("at", (0, 0, 0))
            nodes[i].setdefault("children", []).append(len(nodes))
            nodes.append({"name": f"{r['name']}_{s['collide']}{len(nodes[i]['children'])}", "translation": [(at[a] - nodes[i]["translation"][a]) / k[a] for a in range(3)],
                          "scale": [1 / v for v in k], "extras": {a: v for a, v in s.items() if a != "at"}})

    gl = {"asset": {"version": "2.0", "generator": "vnciv tools/blender/vnkit.py"},
          "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
          "scene": 0, "scenes": [{"nodes": list(range(len(records)))}], "nodes": nodes, "meshes": meshes,
          "accessors": accs, "bufferViews": views, "buffers": [{"byteLength": len(bin_)}]}
    if samplers:
        gl["samplers"] = list(samplers)
    if images:
        gl_imgs = []
        for im in images:
            if "data" in im:
                bv = view(im["data"])
                entry = {"bufferView": bv, "mimeType": im.get("mimeType", "image/webp")}
                if im.get("name"):
                    entry["name"] = im["name"]
                gl_imgs.append(entry)
            else:
                gl_imgs.append(dict(im))
        gl["images"] = gl_imgs
    if textures:
        gl["textures"] = list(textures)
    if materials:
        gl["materials"] = list(materials)
    gl["buffers"][0]["byteLength"] = len(bin_)
    if extras:
        gl["asset"]["extras"] = extras
    js = _pad(json.dumps(gl, separators=(",", ":")).encode(), b" ")
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(bin_), 0x004E4942) + bytes(bin_)
    out = struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body
    with open(path, "wb") as f:
        f.write(out)
    return out


def read_glb(data):
    """GLB bytes -> (json dict, binary chunk bytes)."""
    magic, ver, _ = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67 or ver != 2:
        raise ValueError("not a GLB 2.0 file")
    jl = struct.unpack_from("<I", data, 12)[0]
    js = json.loads(data[20:20 + jl])
    bin_ = data[28 + jl:] if len(data) > 20 + jl else b""
    return js, bin_


_FMT = {SHORT: "h", BYTE: "b", UBYTE: "B", USHORT: "H", UINT: "I", FLOAT: "f"}
_NORM = {SHORT: 32767, BYTE: 127, UBYTE: 255, USHORT: 65535}
_WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def accessor(js, bin_, i):
    """Accessor i as a list of tuples (normalized integers scaled to 0..1 / -1..1)."""
    a = js["accessors"][i]
    v = js["bufferViews"][a["bufferView"]]
    n, f = _WIDTH[a["type"]], _FMT[a["componentType"]]
    size = struct.calcsize(f)
    stride = v.get("byteStride", n * size)
    off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    s = _NORM[a["componentType"]] if a.get("normalized") else 1
    return [tuple(x / s if s != 1 else x for x in struct.unpack_from(f"<{n}{f}", bin_, off + k * stride)) for k in range(a["count"])]


def read_kit(data):
    """A kit pack (as write_glb writes it) -> [{name, pos, nrm, rgba, idx, extras, attrs, primitives?}] in three space
    (node transform applied); attrs = custom/UV/tangent attributes ("_RM", "TEXCOORD_0", "TANGENT", ...)."""
    js, bin_ = read_glb(data)
    out = []
    for node in js["nodes"]:
        if "mesh" not in node:  # (a body's shape: write_glb "shapes")
            continue
        prims = js["meshes"][node["mesh"]]["primitives"]
        t, s = node.get("translation", [0, 0, 0]), node.get("scale", [1, 1, 1])
        if len(prims) == 1:
            prim = prims[0]
            at = prim["attributes"]
            pos = [tuple(t[i] + s[i] * p[i] for i in range(3)) for p in accessor(js, bin_, at["POSITION"])]
            attrs = {k: {"componentType": js["accessors"][v]["componentType"], "normalized": js["accessors"][v].get("normalized", False),
                         "type": js["accessors"][v]["type"], "values": accessor(js, bin_, v)}
                     for k, v in at.items() if k.startswith("_") or k in ("TEXCOORD_0", "TANGENT")}
            rec = {"name": node["name"], "pos": pos, "nrm": accessor(js, bin_, at["NORMAL"]),
                   "rgba": accessor(js, bin_, at["COLOR_0"]), "idx": [i[0] for i in accessor(js, bin_, prim["indices"])],
                   "extras": node.get("extras", {}), "attrs": attrs}
            if "material" in prim:
                rec["material"] = prim["material"]
            out.append(rec)
        else:
            pos, nrm, rgba, idx, prim_spans = [], [], [], [], []
            attrs = {}
            shared_acc = len({p["attributes"]["POSITION"] for p in prims}) == 1
            if shared_acc:
                at0 = prims[0]["attributes"]
                pos = [tuple(t[i] + s[i] * p[i] for i in range(3)) for p in accessor(js, bin_, at0["POSITION"])]
                nrm = accessor(js, bin_, at0["NORMAL"])
                rgba = accessor(js, bin_, at0["COLOR_0"])
                attrs = {k: {"componentType": js["accessors"][v]["componentType"], "normalized": js["accessors"][v].get("normalized", False),
                             "type": js["accessors"][v]["type"], "values": accessor(js, bin_, v)}
                         for k, v in at0.items() if k.startswith("_") or k in ("TEXCOORD_0", "TANGENT")}
                for prim in prims:
                    tri0 = len(idx) // 3
                    p_idx = [i[0] for i in accessor(js, bin_, prim["indices"])]
                    idx.extend(p_idx)
                    prim_spans.append((tri0, len(p_idx) // 3, prim.get("material")))
            else:
                for prim in prims:
                    at = prim["attributes"]
                    v0 = len(pos)
                    pos.extend(tuple(t[i] + s[i] * p[i] for i in range(3)) for p in accessor(js, bin_, at["POSITION"]))
                    nrm.extend(accessor(js, bin_, at["NORMAL"]))
                    rgba.extend(accessor(js, bin_, at["COLOR_0"]))
                    for k, v in at.items():
                        if k.startswith("_") or k in ("TEXCOORD_0", "TANGENT"):
                            if k not in attrs:
                                attrs[k] = {"componentType": js["accessors"][v]["componentType"],
                                            "normalized": js["accessors"][v].get("normalized", False),
                                            "type": js["accessors"][v]["type"], "values": []}
                            attrs[k]["values"].extend(accessor(js, bin_, v))
                    tri0 = len(idx) // 3
                    p_idx = [i[0] + v0 for i in accessor(js, bin_, prim["indices"])]
                    idx.extend(p_idx)
                    prim_spans.append((tri0, len(p_idx) // 3, prim.get("material")))
            out.append({"name": node["name"], "pos": pos, "nrm": nrm, "rgba": rgba, "idx": idx,
                        "extras": node.get("extras", {}), "attrs": attrs, "primitives": prim_spans})
    return out
