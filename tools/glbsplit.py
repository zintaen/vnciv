"""Split a packed GLB into smaller GLBs by top-level node, so the game streams what it needs instead of one big file.

    from tools.glbsplit import read_glb, subset
    part = subset(glb_bytes, lambda n: n.get("name") in want, anims=False)   # GLB bytes of those nodes alone

subset keeps the chosen top-level nodes of the default scene with everything they reach (children, meshes, skins and
their joints, materials, textures, images, samplers, accessors, buffer views), optionally the animations (their
channels to kept nodes), and drops the rest; buffer views are copied as they are (byte strides, KHR_mesh_quantization's
normalised types), so a part loads exactly as the same nodes did in the whole file (sparse morph targets too).
Used by tools/kit_split.py (the tier-A landmark packs, one file per landmark) and tools/chars_split.py (the people:
per character and per LOD).
"""
import json
import struct


def read_glb(data: bytes):
    jl = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack_from("<I", data, o)[0] if o < len(data) else 0
    return j, data[o + 8:o + 8 + bl]


def write_glb(j: dict, bin_: bytes) -> bytes:
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    bin_ = bytes(bin_) + b"\0" * (-len(bin_) % 4)
    total = 12 + 8 + len(js) + (8 + len(bin_) if bin_ else 0)
    out = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js
    return out + (struct.pack("<II", len(bin_), 0x004E4942) + bin_ if bin_ else b"")


def gz(data: bytes) -> bytes:
    """gzip -9 with a fixed header (mtime 0, OS byte 0x13 as Python 3.12 writes it; Blender's 3.13 writes 255): the same
    bytes from Blender's Python and uv's, so a re-export reproduces the committed files."""
    import gzip
    out = gzip.compress(data, 9, mtime=0)
    return out[:9] + b"\x13" + out[10:]


def subset(data: bytes, keep, anims=False) -> bytes:
    """GLB bytes with only the default scene's top-level nodes n where keep(n) (and all they need); anims: True (every
    animation), False, or a predicate on an animation's name."""
    j, b = read_glb(data)
    nodes = j["nodes"]
    roots = [i for i in j["scenes"][j.get("scene", 0)]["nodes"] if keep(nodes[i])]
    order, seen = [], set()

    def visit(i):
        if i in seen:
            return
        seen.add(i)
        order.append(i)
        for c in nodes[i].get("children", []):
            visit(c)

    for r in roots:
        visit(r)
    for i in list(order):  # a skin's joints (in the kept skeleton) must come along
        if "skin" in nodes[i]:
            for k in j["skins"][nodes[i]["skin"]]["joints"]:
                visit(k)
    nmap = {o: n for n, o in enumerate(order)}
    out = {k: v for k, v in j.items() if k not in ("nodes", "meshes", "skins", "materials", "textures", "images", "samplers", "accessors", "bufferViews", "buffers", "animations", "scenes", "scene")}
    acc_map, bv_map, mesh_map, skin_map, mat_map, tex_map, img_map, samp_map = {}, {}, {}, {}, {}, {}, {}, {}
    accs, bvs, meshes, skins, mats, texs, imgs, samps, blob = [], [], [], [], [], [], [], [], bytearray()

    def bv(i):
        if i not in bv_map:
            v = dict(j["bufferViews"][i])
            off, ln = v.get("byteOffset", 0), v["byteLength"]
            blob.extend(b"\0" * (-len(blob) % 8))
            v["buffer"], v["byteOffset"] = 0, len(blob)
            blob.extend(b[off:off + ln])
            bv_map[i] = len(bvs)
            bvs.append(v)
        return bv_map[i]

    def acc(i):
        if i not in acc_map:
            a = dict(j["accessors"][i])
            if "bufferView" in a:
                a["bufferView"] = bv(a["bufferView"])
            if "sparse" in a:  # (morph targets: indices and values each in their own view)
                s = a["sparse"]
                a["sparse"] = {**s, "indices": {**s["indices"], "bufferView": bv(s["indices"]["bufferView"])}, "values": {**s["values"], "bufferView": bv(s["values"]["bufferView"])}}
            acc_map[i] = len(accs)
            accs.append(a)
        return acc_map[i]

    def samp(i):
        if i not in samp_map:
            samp_map[i] = len(samps)
            samps.append(dict(j["samplers"][i]))
        return samp_map[i]

    def img(i):
        if i not in img_map:
            im = dict(j["images"][i])
            if "bufferView" in im:
                im["bufferView"] = bv(im["bufferView"])
            img_map[i] = len(imgs)
            imgs.append(im)
        return img_map[i]

    def tex(i):
        if i not in tex_map:
            t = dict(j["textures"][i])
            if t.get("sampler") is not None:
                t["sampler"] = samp(t["sampler"])
            if t.get("source") is not None:
                t["source"] = img(t["source"])
            tex_map[i] = len(texs)
            texs.append(t)
        return tex_map[i]

    def _remap_tex_refs(obj, key=None):
        if isinstance(obj, dict):
            if key and key.endswith("Texture") and "index" in obj:
                return {**obj, "index": tex(obj["index"])}
            return {k: _remap_tex_refs(v, k) for k, v in obj.items()}
        if isinstance(obj, list):
            return [_remap_tex_refs(v) for v in obj]
        return obj

    def mat(i):
        if i not in mat_map:
            m = _remap_tex_refs(j["materials"][i])
            mat_map[i] = len(mats)
            mats.append(m)
        return mat_map[i]

    def mesh(i):
        if i not in mesh_map:
            m = dict(j["meshes"][i])
            prims = []
            for p in m["primitives"]:
                p = dict(p)
                p["attributes"] = {k: acc(v) for k, v in p["attributes"].items()}
                if "indices" in p:
                    p["indices"] = acc(p["indices"])
                if "material" in p:
                    p["material"] = mat(p["material"])
                if "targets" in p:
                    p["targets"] = [{k: acc(v) for k, v in t.items()} for t in p["targets"]]
                prims.append(p)
            m["primitives"] = prims
            mesh_map[i] = len(meshes)
            meshes.append(m)
        return mesh_map[i]

    def skin(i):
        if i not in skin_map:
            s = dict(j["skins"][i])
            s["joints"] = [nmap[k] for k in s["joints"]]
            if "skeleton" in s:
                s["skeleton"] = nmap[s["skeleton"]]
            if "inverseBindMatrices" in s:
                s["inverseBindMatrices"] = acc(s["inverseBindMatrices"])
            skin_map[i] = len(skins)
            skins.append(s)
        return skin_map[i]

    new_nodes = []
    for o in order:
        n = dict(nodes[o])
        if "children" in n:
            n["children"] = [nmap[c] for c in n["children"]]
        if "mesh" in n:
            n["mesh"] = mesh(n["mesh"])
        if "skin" in n:
            n["skin"] = skin(n["skin"])
        new_nodes.append(n)
    out_anims = []
    for a in [a for a in j.get("animations", []) if anims is True or (anims and anims(a["name"]))]:
        ch = [c for c in a["channels"] if c["target"].get("node") in nmap]
        if not ch:
            continue
        smap, samplers = {}, []
        for c in ch:
            if c["sampler"] not in smap:
                s = dict(a["samplers"][c["sampler"]])
                s["input"], s["output"] = acc(s["input"]), acc(s["output"])
                smap[c["sampler"]] = len(samplers)
                samplers.append(s)
        out_anims.append({**a, "samplers": samplers, "channels": [{**c, "sampler": smap[c["sampler"]], "target": {**c["target"], "node": nmap[c["target"]["node"]]}} for c in ch]})
    sc = dict(j["scenes"][j.get("scene", 0)])
    sc["nodes"] = [nmap[r] for r in roots]
    out.update(scene=0, scenes=[sc], nodes=new_nodes, accessors=accs, bufferViews=bvs, buffers=[{"byteLength": len(blob) + (-len(blob) % 4)}])
    for k, v in (("meshes", meshes), ("skins", skins), ("materials", mats), ("textures", texs), ("images", imgs), ("samplers", samps), ("animations", out_anims)):
        if v:
            out[k] = v
    return write_glb(out, bytes(blob))


if __name__ == "__main__":  # self-check: a whole-file subset round-trips every node; a one-node subset is smaller
    import gzip
    import sys
    from pathlib import Path

    src = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "web/assets/game/props.glb.gz")
    raw = gzip.decompress(src.read_bytes())
    j0, _ = read_glb(raw)
    whole = subset(raw, lambda n: True, anims=True)
    j1, _ = read_glb(whole)
    assert [n.get("name") for n in j1["nodes"]] == [j0["nodes"][i].get("name") for i in range(len(j0["nodes"]))] or len(j1["nodes"]) == len(j0["nodes"])
    first = j0["nodes"][j0["scenes"][0]["nodes"][0]]["name"]
    one = subset(raw, lambda n: n.get("name") == first)
    assert len(one) < len(whole) and read_glb(one)[0]["nodes"][0]["name"] == first
    print("glbsplit ok:", src.name, len(raw), "→ whole", len(whole), "one node", len(one))
