"""A minimal GLB writer (and reader) for the asset kit: one node + mesh per asset, KHR_mesh_quantization (positions
int16 with the node's translation/scale, normals int8, COLOR_0 uint8 RGBA: rgb = colour with baked AO, alpha = tint
code / 2), uint16/uint32 indices, no materials or textures; plants add TEXCOORD_0 (uint16, the foliage atlas) and _WIND
(uint8 bend, flutter) through a record's attrs (vnkit_lib.Asset.build). Plain Python (also runs outside Blender)."""
import json
import struct

SHORT, BYTE, UBYTE, USHORT, UINT, FLOAT = 5122, 5120, 5121, 5123, 5125, 5126


def _pad(b, ch=b"\0"):
    return b + ch * (-len(b) % 4)


def _quant(v, meta):
    """A float tuple → the accessor's component values (normalized integers scaled; floats kept)."""
    ct, s = meta["componentType"], _NORM.get(meta["componentType"]) if meta.get("normalized") else None
    if ct == FLOAT:
        return tuple(float(x) for x in v)
    lo = -s if ct in (SHORT, BYTE) else 0
    return tuple(max(lo, min(s, round(x * s))) if s else round(x) for x in v)


def write_glb(records, path, extras=None):
    """records: [{name, loops: [(pos, nrm, rgba)…], tris: [(a, b, c)…], attrs?: {NAME: {componentType, normalized,
    type, values: [per loop]}}, …extras}] → bytes written to path. attrs: extra vertex attributes kept as they were
    read (e.g. a pack's "_RM" roughness/metalness), welded with the rest."""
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

    for r in records:
        # weld identical corners (quantized) into vertices
        lo = [min(p[0][i] for p in r["loops"]) for i in range(3)]
        hi = [max(p[0][i] for p in r["loops"]) for i in range(3)]
        ctr = [(lo[i] + hi[i]) / 2 for i in range(3)]
        half = [max((hi[i] - lo[i]) / 2, 1e-4) for i in range(3)]
        if r.get("rm") and "attrs" not in r:  # culture3d PBR inputs (vnkit_lib): _RM = (roughness, metalness) uint8
            r["attrs"] = {"_RM": {"componentType": UBYTE, "normalized": True, "type": "VEC2", "values": r["rm"]}}
        index_of, P, N, Cc, remap = {}, [], [], [], []
        X = {k: [] for k in r.get("attrs", {})}
        for li, (pos, nrm, rgba) in enumerate(r["loops"]):
            q = tuple(max(-32767, min(32767, round((pos[i] - ctr[i]) / half[i] * 32767))) for i in range(3))
            n = tuple(max(-127, min(127, round(c * 127))) for c in nrm)
            c = tuple(max(0, min(255, round(x * 255))) for x in rgba)
            xs = tuple(_quant(a["values"][li], a) for a in r.get("attrs", {}).values())
            k = (q, n, c, xs)
            if k not in index_of:
                index_of[k] = len(P); P.append(q); N.append(n); Cc.append(c)
                for name, v in zip(X, xs):
                    X[name].append(v)
            remap.append(index_of[k])
        idx = [remap[i] for t in r["tris"] for i in t]
        big = len(P) > 65535
        pv = view(b"".join(struct.pack("<hhhh", *q, 0) for q in P), 8, 34962)
        nv = view(b"".join(struct.pack("<bbbb", *n, 0) for n in N), 4, 34962)
        cv = view(b"".join(struct.pack("<BBBB", *c) for c in Cc), 4, 34962)
        iv = view(struct.pack(f"<{len(idx)}{'I' if big else 'H'}", *idx), None, 34963)
        a0 = len(accs)
        accs += [
            {"bufferView": pv, "componentType": SHORT, "count": len(P), "type": "VEC3",
             "min": [min(q[i] for q in P) for i in range(3)], "max": [max(q[i] for q in P) for i in range(3)]},
            {"bufferView": nv, "componentType": BYTE, "normalized": True, "count": len(N), "type": "VEC3"},
            {"bufferView": cv, "componentType": UBYTE, "normalized": True, "count": len(Cc), "type": "VEC4"},
            {"bufferView": iv, "componentType": UINT if big else USHORT, "count": len(idx), "type": "SCALAR"},
        ]
        attributes = {"POSITION": a0, "NORMAL": a0 + 1, "COLOR_0": a0 + 2}
        for name, vals in X.items():
            m = r["attrs"][name]
            f = _FMT[m["componentType"]]
            el = struct.calcsize(f) * _WIDTH[m["type"]]
            stride = el + (-el % 4)  # (vertex attribute elements start on 4-byte boundaries)
            raw = b"".join(struct.pack(f"<{len(v)}{f}", *v) + b"\0" * (stride - el) for v in vals)
            accs.append({"bufferView": view(raw, stride, 34962), "componentType": m["componentType"], "count": len(vals),
                         "type": m["type"], **({"normalized": True} if m.get("normalized") else {})})
            attributes[name] = len(accs) - 1
        meshes.append({"name": r["name"], "primitives": [{"attributes": attributes, "indices": a0 + 3}]})
        nodes.append({"name": r["name"], "mesh": len(meshes) - 1, "translation": ctr, "scale": [h / 32767 for h in half],
                      "extras": {k: r[k] for k in ("size", "min", "tint", "note", "rail", "hide", "impostor") if r.get(k) not in (None, "")}})
        r["verts"], r["tri_count"] = len(P), len(idx) // 3
    gl = {"asset": {"version": "2.0", "generator": "vnciv tools/blender/vnkit.py"},
          "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
          "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
          "accessors": accs, "bufferViews": views, "buffers": [{"byteLength": len(bin_)}]}
    if extras:
        gl["asset"]["extras"] = extras
    js = _pad(json.dumps(gl, separators=(",", ":")).encode(), b" ")
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(bin_), 0x004E4942) + bytes(bin_)
    out = struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body
    with open(path, "wb") as f:
        f.write(out)
    return out


def read_glb(data):
    """GLB bytes → (json dict, binary chunk bytes)."""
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
    """A kit pack (as write_glb writes it) → [{name, pos, nrm, rgba, idx, extras, attrs}] in three space (node
    transform applied); attrs = the custom vertex attributes ("_RM" …) with their accessor format."""
    js, bin_ = read_glb(data)
    out = []
    for node in js["nodes"]:
        prim = js["meshes"][node["mesh"]]["primitives"][0]
        at = prim["attributes"]
        t, s = node.get("translation", [0, 0, 0]), node.get("scale", [1, 1, 1])
        pos = [tuple(t[i] + s[i] * p[i] for i in range(3)) for p in accessor(js, bin_, at["POSITION"])]
        attrs = {k: {"componentType": js["accessors"][v]["componentType"], "normalized": js["accessors"][v].get("normalized", False),
                     "type": js["accessors"][v]["type"], "values": accessor(js, bin_, v)} for k, v in at.items() if k.startswith("_") or k == "TEXCOORD_0"}
        out.append({"name": node["name"], "pos": pos, "nrm": accessor(js, bin_, at["NORMAL"]),
                    "rgba": accessor(js, bin_, at["COLOR_0"]), "idx": [i[0] for i in accessor(js, bin_, prim["indices"])],
                    "extras": node.get("extras", {}), "attrs": attrs})
    return out
