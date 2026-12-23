"""GLB writer for the G5a characters and drivable vehicles (tools/blender/chars.py): a node tree, quantized meshes
(KHR_mesh_quantization, like glb.py), one shared skin and animations. Plain Python (also runs outside Blender).

* Plain meshes (vehicle parts, props): positions int16 dequantized by their node's translation/scale (as glb.py), so
  every mesh sits in a leaf node of its own under a pivot node that code may rotate (wheels, steering).
* Skinned meshes: positions normalized int16 in a uniform box (so normals stay valid), the dequantization folded into
  the inverse bind matrices (IBM' = IBM · T(centre) · S(half)); JOINTS_0 uint8, WEIGHTS_0 normalized uint8.
* Animations: LINEAR samplers, times float, rotations normalized int16 (glTF core allows it), translations float.
"""
import json
import struct

SHORT, BYTE, UBYTE, USHORT, UINT, FLOAT = 5122, 5120, 5121, 5123, 5125, 5126


def _pad(b, ch=b"\0"):
    return b + ch * (-len(b) % 4)


def _q(x):
    return max(-32767, min(32767, round(x * 32767)))


class GLB:
    def __init__(self):
        self.bin, self.views, self.accs = bytearray(), [], []
        self.nodes, self.meshes, self.skins, self.anims = [], [], [], []
        self.mats, self.texs, self.imgs, self.samps = [], [], [], []
        self.roots = []
        self._times = {}
        self._pbr_cache = {}

    def _default_sampler(self):
        if not self.samps:
            self.samps.append({"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497})
        return 0

    def _add_image_tex(self, data: bytes, mime: str = "image/webp") -> int:
        bv = self.view(data)
        self.imgs.append({"bufferView": bv, "mimeType": mime})
        img_i = len(self.imgs) - 1
        self.texs.append({"sampler": self._default_sampler(), "source": img_i})
        return len(self.texs) - 1

    def add_pbr_material(
        self,
        albedo_bytes: bytes | None = None,
        orm_bytes: bytes | None = None,
        normal_bytes: bytes | None = None,
        mime: str = "image/webp",
        roughness: float | None = None,
        metalness: float | None = None,
        double_sided: bool = False,
        name: str = "pbr",
        key=None,
    ) -> int:
        if key is not None and key in self._pbr_cache:
            return self._pbr_cache[key]
        eff_rough = 1.0 if (roughness is None and orm_bytes) else (0.4 if roughness is None else roughness)
        eff_metal = 1.0 if (metalness is None and orm_bytes) else (0.0 if metalness is None else metalness)
        pbr = {"roughnessFactor": float(eff_rough), "metallicFactor": float(eff_metal)}
        if albedo_bytes:
            pbr["baseColorTexture"] = {"index": self._add_image_tex(albedo_bytes, mime)}
        orm_tex = self._add_image_tex(orm_bytes, mime) if orm_bytes else None
        if orm_tex is not None:
            pbr["metallicRoughnessTexture"] = {"index": orm_tex}
        mat = {"name": name, "pbrMetallicRoughness": pbr}
        if orm_tex is not None:
            mat["occlusionTexture"] = {"index": orm_tex}
        if normal_bytes:
            mat["normalTexture"] = {"index": self._add_image_tex(normal_bytes, mime)}
        if double_sided:
            mat["doubleSided"] = True
        self.mats.append(mat)
        mi = len(self.mats) - 1
        if key is not None:
            self._pbr_cache[key] = mi
        return mi

    def view(self, data, stride=None, target=None):
        off = len(self.bin)
        self.bin.extend(_pad(bytes(data)))
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if stride:
            v["byteStride"] = stride
        if target:
            v["target"] = target
        self.views.append(v)
        return len(self.views) - 1

    def acc(self, data, ctype, count, typ, stride=None, target=None, normalized=False, mn=None, mx=None):
        a = {"bufferView": self.view(data, stride, target), "componentType": ctype, "count": count, "type": typ}
        if normalized:
            a["normalized"] = True
        if mn is not None:
            a["min"], a["max"] = mn, mx
        self.accs.append(a)
        return len(self.accs) - 1

    def node(self, name, parent=None, **kw):
        n = {"name": name, **{k: v for k, v in kw.items() if v is not None}}
        self.nodes.append(n)
        i = len(self.nodes) - 1
        if parent is None:
            self.roots.append(i)
        else:
            self.nodes[parent].setdefault("children", []).append(i)
        return i

    def mesh(self, rec, joints=None, box=None):
        """rec: {name, loops: [(pos, nrm, rgba)…], tris[, rm: [(rough, metal)…], lamp: [0..4…]}; joints: one joint index per loop
        (rigid skinning), quantized in the uniform box (centre, half) given (shared by every figure, so that one skin
        fits them all). Returns (mesh index, centre, half 3-list)."""
        L = rec["loops"]
        rm_list = rec.get("rm") or rec.get("attrs", {}).get("_RM", {}).get("values")
        lamp_raw = rec.get("lamp")
        lamp_attr = rec.get("attrs", {}).get("_LAMP", {}).get("values")
        uv_list = rec.get("uv")
        mat_idx = rec.get("material")
        if box:
            ctr, half = list(box[0]), [box[1]] * 3
        else:
            lo = [min(p[0][i] for p in L) for i in range(3)]
            hi = [max(p[0][i] for p in L) for i in range(3)]
            ctr = [(lo[i] + hi[i]) / 2 for i in range(3)]
            half = [max(1e-4, *((hi[i] - lo[i]) / 2 for i in range(3)))] * 3  # uniform, or the node's scale skews the normals
        index_of, P, N, Cc, U, J, Rm, Lp, remap = {}, [], [], [], [], [], [], [], []
        for k, (pos, nrm, rgba) in enumerate(L):
            q = tuple(_q((pos[i] - ctr[i]) / half[i]) for i in range(3))
            n = tuple(max(-127, min(127, round(c * 127))) for c in nrm)
            c = tuple(max(0, min(255, round(x * 255))) for x in rgba)
            u = tuple(max(0, min(65535, round(x * 65535))) for x in (uv_list[k][0], 1.0 - uv_list[k][1])) if uv_list else None
            j = joints[k] if joints else 0
            rm = tuple(max(0, min(255, round(x * 255))) for x in rm_list[k]) if rm_list else None
            if lamp_raw is not None:
                lp = max(0, min(255, round(lamp_raw[k] * 255 / 4)))
            elif lamp_attr is not None:
                lv = lamp_attr[k]
                lp = max(0, min(255, round((lv[0] if isinstance(lv, (tuple, list)) else lv) * 255)))
            else:
                lp = None
            key = (q, n, c, u, j, rm, lp)
            if key not in index_of:
                index_of[key] = len(P); P.append(q); N.append(n); Cc.append(c); J.append(j)
                if u is not None:
                    U.append(u)
                if rm is not None:
                    Rm.append(rm)
                if lp is not None:
                    Lp.append(lp)
            remap.append(index_of[key])
        idx = [remap[i] for t in rec["tris"] for i in t]
        big = len(P) > 65535
        a = {
            "POSITION": self.acc(b"".join(struct.pack("<hhhh", *q, 0) for q in P), SHORT, len(P), "VEC3", 8, 34962,
                                 normalized=bool(joints), mn=[min(q[i] for q in P) for i in range(3)], mx=[max(q[i] for q in P) for i in range(3)]),
            "NORMAL": self.acc(b"".join(struct.pack("<bbbb", *n, 0) for n in N), BYTE, len(N), "VEC3", 4, 34962, normalized=True),
            "COLOR_0": self.acc(b"".join(struct.pack("<BBBB", *c) for c in Cc), UBYTE, len(Cc), "VEC4", 4, 34962, normalized=True),
        }
        if U:
            a["TEXCOORD_0"] = self.acc(b"".join(struct.pack("<HH", *u) for u in U), USHORT, len(U), "VEC2", 4, 34962, normalized=True)
        if Rm:
            a["_RM"] = self.acc(b"".join(struct.pack("<BBxx", *rm) for rm in Rm), UBYTE, len(Rm), "VEC2", 4, 34962, normalized=True)
        if Lp:
            a["_LAMP"] = self.acc(b"".join(struct.pack("<Bxxx", lp) for lp in Lp), UBYTE, len(Lp), "SCALAR", 4, 34962, normalized=True)
        if joints:
            a["JOINTS_0"] = self.acc(b"".join(struct.pack("<BBBB", j, 0, 0, 0) for j in J), UBYTE, len(J), "VEC4", 4, 34962)
            a["WEIGHTS_0"] = self.acc(struct.pack("<BBBB", 255, 0, 0, 0) * len(J), UBYTE, len(J), "VEC4", 4, 34962, normalized=True)
        ia = self.acc(struct.pack(f"<{len(idx)}{'I' if big else 'H'}", *idx), UINT if big else USHORT, len(idx), "SCALAR", target=34963)
        prim = {"attributes": a, "indices": ia}
        if mat_idx is not None:
            prim["material"] = int(mat_idx)
        self.meshes.append({"name": "geo_" + rec["name"], "primitives": [prim]})
        rec["verts"], rec["tri_count"] = len(P), len(idx) // 3
        return len(self.meshes) - 1, ctr, half

    def skinned(self, name, m, ctr, half, material=None):
        """A smooth-skinned mesh from arrays (humans.merge(): V, N, C, tint, J, w, T, UV, fab[, morphs]), positions
        normalized int16 in the shared box (centre, half), COLOR_0 alpha = (tint + 4 × material) / 16, JOINTS_0 uint8 × 4,
        WEIGHTS_0 normalized uint8 × 4, TEXCOORD_0 normalized uint16 (0..1), _FAB uint8 (fabric tile), morph targets
        (POSITION deltas in the box's normalized units, sparse float) named in extras.targetNames.
        Identical quantized vertices are welded. Returns (mesh index, verts, tris)."""
        morphs = m.get("morphs") or {}
        names = list(morphs)
        index_of, P, N, Cc, J, Wt, U, Fb, Md, remap = {}, [], [], [], [], [], [], [], [], []
        for k in range(len(m["V"])):
            q = tuple(_q((m["V"][k][i] - ctr[i]) / half) for i in range(3))
            n = tuple(max(-127, min(127, round(c * 127))) for c in m["N"][k])
            c = tuple(max(0, min(255, round(x * 255))) for x in (*m["C"][k], m["tint"][k] / 16))
            w = [round(x * 255) for x in m["w"][k]]
            w[0] += 255 - sum(w)
            j = tuple(int(x) for x in m["J"][k])
            uv = tuple(max(0, min(65535, round(x * 65535))) for x in (m["UV"][k][0], 1 - m["UV"][k][1]))
            fb = int(m["fab"][k])
            md = tuple(tuple(round(float(x) / half, 5) for x in morphs[nm][k]) for nm in names)
            key = (q, n, c, j, tuple(w), uv, fb, md)
            if key not in index_of:
                index_of[key] = len(P); P.append(q); N.append(n); Cc.append(c); J.append(j); Wt.append(w); U.append(uv); Fb.append(fb); Md.append(md)
            remap.append(index_of[key])
        idx = [remap[int(i)] for t in m["T"] for i in t]
        # vertices in first-use order (indices then climb slowly: much better gzip), triangles kept in order
        order, seen = [], {}
        for i in idx:
            if i not in seen:
                seen[i] = len(order); order.append(i)
        idx = [seen[i] for i in idx]
        P, N, Cc, J, Wt, U, Fb, Md = ([X[i] for i in order] for X in (P, N, Cc, J, Wt, U, Fb, Md))
        big = len(P) > 65535
        a = {
            "POSITION": self.acc(b"".join(struct.pack("<hhhh", *q, 0) for q in P), SHORT, len(P), "VEC3", 8, 34962,
                                 normalized=True, mn=[min(q[i] for q in P) for i in range(3)], mx=[max(q[i] for q in P) for i in range(3)]),
            "NORMAL": self.acc(b"".join(struct.pack("<bbbb", *n, 0) for n in N), BYTE, len(N), "VEC3", 4, 34962, normalized=True),
            "COLOR_0": self.acc(b"".join(struct.pack("<BBBB", *c) for c in Cc), UBYTE, len(Cc), "VEC4", 4, 34962, normalized=True),
            "JOINTS_0": self.acc(b"".join(struct.pack("<BBBB", *j) for j in J), UBYTE, len(J), "VEC4", 4, 34962),
            "WEIGHTS_0": self.acc(b"".join(struct.pack("<BBBB", *w) for w in Wt), UBYTE, len(Wt), "VEC4", 4, 34962, normalized=True),
            "TEXCOORD_0": self.acc(b"".join(struct.pack("<HH", *u) for u in U), USHORT, len(U), "VEC2", 4, 34962, normalized=True),
            "_FAB": self.acc(b"".join(struct.pack("<Bxxx", f) for f in Fb), UBYTE, len(Fb), "SCALAR", 4, 34962),
        }
        prim = {"attributes": a}
        if material is not None:
            prim["material"] = int(material)
        if names:
            prim["targets"] = []
            for t, nm in enumerate(names):
                nz = [i for i, d in enumerate(Md) if any(abs(x) > 1e-6 for x in d[t])] or [0]
                lo = [min(Md[i][t][c] for i in nz) for c in range(3)]
                hi = [max(Md[i][t][c] for i in nz) for c in range(3)]
                small = len(P) < 65536  # (KHR_mesh_quantization: morph deltas as normalized int16 of the box units)
                acc = {"componentType": SHORT, "normalized": True, "count": len(P), "type": "VEC3",
                       "min": [_q(x) / 32767 for x in lo], "max": [_q(x) / 32767 for x in hi],
                       "sparse": {"count": len(nz),
                                  "indices": {"bufferView": self.view(struct.pack(f"<{len(nz)}{'H' if small else 'I'}", *nz)), "componentType": USHORT if small else UINT},
                                  "values": {"bufferView": self.view(b"".join(struct.pack("<3h", *(_q(x) for x in Md[i][t])) for i in nz))}}}
                self.accs.append(acc)
                prim["targets"].append({"POSITION": len(self.accs) - 1})
        ia = self.acc(struct.pack(f"<{len(idx)}{'I' if big else 'H'}", *idx), UINT if big else USHORT, len(idx), "SCALAR", target=34963)
        prim["indices"] = ia
        mesh = {"name": "geo_" + name, "primitives": [prim]}
        if names:
            mesh["extras"] = {"targetNames": names}
            mesh["weights"] = [0.0] * len(names)
        self.meshes.append(mesh)
        return len(self.meshes) - 1, len(P), len(idx) // 3

    def leaf(self, rec, parent, name=None, extras=None):
        """A plain (unskinned) mesh in a leaf node whose translation/scale dequantize it."""
        m, ctr, half = self.mesh(rec)
        return self.node(name or rec["name"], parent, mesh=m, translation=ctr, scale=[h / 32767 for h in half], extras=extras)

    def skin(self, joint_nodes, ibms):
        """ibms: column-major 16-float lists, one per joint."""
        acc = self.acc(b"".join(struct.pack("<16f", *m) for m in ibms), FLOAT, len(ibms), "MAT4")
        self.skins.append({"joints": joint_nodes, "inverseBindMatrices": acc, "skeleton": joint_nodes[0]})
        return len(self.skins) - 1

    def _time_acc(self, times):
        key = tuple(round(t, 5) for t in times)
        if key not in self._times:
            self._times[key] = self.acc(struct.pack(f"<{len(times)}f", *times), FLOAT, len(times), "SCALAR", mn=[min(times)], mx=[max(times)])
        return self._times[key]

    def animation(self, name, tracks, extras=None):
        """tracks: [(node, "rotation"|"translation", times, values)] (rotation values (x, y, z, w) unit quaternions)."""
        samplers, channels = [], []
        for node, path, times, vals in tracks:
            ti = self._time_acc(times)
            if path == "rotation":
                vi = self.acc(b"".join(struct.pack("<4h", *(_q(c) for c in v)) for v in vals), SHORT, len(vals), "VEC4", normalized=True)
            else:
                vi = self.acc(b"".join(struct.pack("<3f", *v) for v in vals), FLOAT, len(vals), "VEC3")
            samplers.append({"input": ti, "output": vi, "interpolation": "LINEAR"})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": node, "path": path}})
        a = {"name": name, "samplers": samplers, "channels": channels}
        if extras:
            a["extras"] = extras
        self.anims.append(a)

    def write(self, path, extras=None):
        gl = {"asset": {"version": "2.0", "generator": "vnciv tools/blender/chars.py"},
              "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
              "scene": 0, "scenes": [{"nodes": self.roots}], "nodes": self.nodes, "meshes": self.meshes,
              "accessors": self.accs, "bufferViews": self.views, "buffers": [{"byteLength": len(self.bin)}]}
        if self.skins:
            gl["skins"] = self.skins
        if self.mats:
            gl["materials"] = self.mats
        if self.texs:
            gl["textures"] = self.texs
        if self.imgs:
            gl["images"] = self.imgs
        if self.samps:
            gl["samplers"] = self.samps
        if self.anims:
            gl["animations"] = self.anims
        if extras:
            gl["asset"]["extras"] = extras
        js = _pad(json.dumps(gl, separators=(",", ":")).encode(), b" ")
        body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(self.bin), 0x004E4942) + bytes(self.bin)
        out = struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body
        if path:
            with open(path, "wb") as f:
                f.write(out)
        return out
