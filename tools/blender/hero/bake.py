"""The heroes' textures and GLBs, from geo.py's meshes (plain Python; every texture is made here, no photographs):

    uv run --no-project --with numpy --with pillow --with scipy python tools/blender/hero/bake.py M IN.npz OUT_DIR

Per material: rasterize the parts in UV space (place, normal, occlusion, the shipped mesh's own shading frame), paint
height, colour, roughness and metalness there (paint.py), and turn folds + height into the normal map in exactly the
frame three.js derives from the UVs. LOD0 and LOD1 share the textures. Checks itself at the end (check())."""
import gzip
import io
import os
import struct
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..")]
import chars_glb as G  # noqa: E402
import paint  # noqa: E402

# material: (map size, what the runtime adds: detail tile, sheen …)
MATS = {"M": dict(head=1024, limb=1024, eye=256, lash=512, hair=1024, suit=2048, armour=2048, hat=1024, cape=1024),
        "F": dict(head=1024, limb=1024, eye=256, lash=512, hair=1024, silk=2048, gold=1024, hat=1024, cape=1024)}
QUALITY = dict(suit=(84, 88), armour=(80, 80), silk=(86, 86), head=(90, 88), hair=(80, 60), hat=(86, 80))
ALPHA = {"lash", "hair"}
BOX = 1.0  # positions are int16 in ±1 m about (0, 0.85, 0)
CTR = np.array([0, 0.85, 0])


def raster(n, UV, T, chans):
    """Interpolate per-vertex channels over the triangles into n×n images. Returns (coverage, {name: image}, tri id)."""
    tid = np.full((n, n), -1, np.int32); out = {k: np.zeros((n, n) + a.shape[1:], np.float32) for k, a in chans.items()}
    P = UV * n - 0.5; A = P[T]
    lo = np.maximum(np.floor(A.min(1)).astype(int), 0); hi = np.minimum(np.ceil(A.max(1)).astype(int), n - 1)
    den = (A[:, 1, 1] - A[:, 2, 1]) * (A[:, 0, 0] - A[:, 2, 0]) + (A[:, 2, 0] - A[:, 1, 0]) * (A[:, 0, 1] - A[:, 2, 1])
    for k in np.nonzero(np.abs(den) > 1e-9)[0]:
        (x0, y0), (x1, y1), (x2, y2) = A[k]; ax, ay = lo[k]; bx, by = hi[k]
        if bx < ax or by < ay:
            continue
        gx = np.arange(ax, bx + 1)[None, :]; gy = np.arange(ay, by + 1)[:, None]
        a = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / den[k]; b = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / den[k]; c = 1 - a - b
        m = (a > -0.02) & (b > -0.02) & (c > -0.02)
        if not m.any():
            continue
        ys, xs = np.nonzero(m); w = np.stack([a[m], b[m], c[m]], 1); ys += ay; xs += ax; tid[ys, xs] = k
        for q, arr in chans.items():
            v = arr[T[k]]; out[q][ys, xs] = w @ v
    return tid >= 0, out, tid


def grads(V, UV, T):
    """∇u, ∇v per triangle (1/m, in the triangle's plane)."""
    a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]; ua, ub, uc = UV[T[:, 0]], UV[T[:, 1]], UV[T[:, 2]]
    e1, e2 = b - a, c - a; n = np.cross(e1, e2); A = (n * n).sum(1, keepdims=True); A = np.maximum(A, 1e-18)
    g1, g2 = np.cross(e2, n) / A, np.cross(n, e1) / A  # duals of e1, e2
    d1, d2 = ub - ua, uc - ua
    return g1 * d1[:, :1] + g2 * d2[:, :1], g1 * d1[:, 1:] + g2 * d2[:, 1:]


def unit(a):
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)


def join(D, names, lv):
    V, N, UV, T, W, AO, pid, X, o = [], [], [], [], [], [], [], {}, 0
    for i, n in enumerate(names):
        k = f"{n}|{lv}|" if f"{n}|{lv}|V" in D else f"{n}|lo|"
        v = D[k + "V"]; V.append(v); N.append(D[k + "N"]); UV.append(D[k + "UV"]); T.append(D[k + "T"] + o); W.append(D[k + "W"]); AO.append(D[k + "AO"]); pid.append(np.full(len(v), i))
        o += len(v)
    return dict(V=np.vstack(V), N=np.vstack(N), UV=np.vstack(UV), T=np.vstack(T), W=np.vstack(W), AO=np.concatenate(AO), pid=np.concatenate(pid))


def bake(D, hid, mat, n):
    names = [k[:-4] for k in D if k.endswith("|mat") and str(D[k]) == mat]
    hi, lo = join(D, names, "hi"), join(D, names, "lo")
    ch = dict(P=hi["V"], N=hi["N"], AO=hi["AO"][:, None], pid=hi["pid"][:, None].astype(float))
    for nm in names:  # painted masks carried by the mesh (lips, cheeks …)
        for k in D:
            if k.startswith(f"{nm}|lo|x_") and k[-4:] not in ("flat", "_pin"):
                ch.setdefault(k.split("x_")[1], np.zeros((len(hi["V"]), 1)))[hi["pid"] == names.index(nm), 0] = D[k]
    ok, M, _ = raster(n, hi["UV"], hi["T"], ch)
    Gu, Gv = grads(lo["V"], lo["UV"], lo["T"]); ok2, ML, tid = raster(n, lo["UV"], lo["T"], dict(N=lo["N"]))
    ok |= ok2; ix = nd.distance_transform_edt(~ok, return_distances=False, return_indices=True)
    fill = lambda a: a[ix[0], ix[1]]  # noqa: E731
    # texels only the shipped mesh covers take the nearest painted neighbour
    have = M["P"].any(-1); jx = nd.distance_transform_edt(~have, return_distances=False, return_indices=True)
    M = {k: a[jx[0], jx[1]] for k, a in M.items()}
    kx = nd.distance_transform_edt(~ok2, return_distances=False, return_indices=True); Nl = unit(ML["N"][kx[0], kx[1]]); tid = tid[kx[0], kx[1]]; gu, gv = Gu[tid], Gv[tid]
    pid = np.rint(M["pid"][..., 0]).astype(int); lab = np.array([str(D[m + "|paint"]) for m in names])
    c = paint.Canvas(n, M["P"].astype(np.float64), unit(M["N"].astype(np.float64)), M["AO"][..., 0].astype(np.float64), pid, lab, {k: a[..., 0] for k, a in M.items() if k not in ("P", "N", "AO", "pid")}, D, hid)
    h, rgb, ro, me, al = paint.PAINT[mat](c)
    if h is None:
        nm = None
    else:
        d = lambda ax: np.where((np.roll(pid, -1, ax) == pid) & (np.roll(pid, 1, ax) == pid), (np.roll(h, -1, ax) - np.roll(h, 1, ax)) / 2, 0) * n  # noqa: E731
        # (per texel of the shipped mesh's gradients: 1/m)
        Nt = unit(unit(M["N"]) - d(1)[..., None] * gu - d(0)[..., None] * gv)
        # three.js: T = ∇u and B = ∇v made square to the normal, both over the longer one's length
        s = lambda g: g - (g * Nl).sum(-1, keepdims=True) * Nl  # noqa: E731
        Tt, Bt = s(gu), s(gv); k = 1 / np.sqrt(np.maximum(np.maximum((Tt * Tt).sum(-1), (Bt * Bt).sum(-1)), 1e-12)); Tt = Tt * k[..., None]; Bt = Bt * k[..., None]
        tt, tb, bb = (Tt * Tt).sum(-1), (Tt * Bt).sum(-1), (Bt * Bt).sum(-1); a, b = (Nt * Tt).sum(-1), (Nt * Bt).sum(-1); det = np.maximum(tt * bb - tb * tb, 1e-6)
        x, y, z = (a * bb - b * tb) / det, (b * tt - a * tb) / det, np.maximum((Nt * Nl).sum(-1), 0.08)
        q = unit(np.stack([x, -y, z], -1)); q[..., :2] = np.clip(q[..., :2], -0.96, 0.96)
        nm = fill(q) * 0.5 + 0.5
    orm = np.stack([np.clip(M["AO"][..., 0], 0, 1) if c.ao is None else np.clip(c.ao, 0, 1), ro, me], -1)
    return fill(rgb), nm, fill(orm), (fill(al) if al is not None else None)


def webp(a, q, lossless=False):
    b = io.BytesIO(); im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    im.save(b, "WEBP", quality=q, method=6, lossless=lossless, exact=True, **({} if lossless else dict(use_sharp_yuv=True, alpha_quality=70)))
    return b.getvalue()


def q16(a):
    return np.clip(np.rint(a * 32767), -32767, 32767).astype("<i2")


def skinned(g, m, mat, morphs=None):
    """A skinned mesh in the glTF, quantized; identical vertices were welded by geo.py."""
    # vertices in first-use order: indices climb slowly and gzip does better
    _, first = np.unique(m["T"].ravel(), return_index=True); order = m["T"].ravel()[np.sort(first)]; re = np.full(len(m["V"]), -1); re[order] = np.arange(len(order)); T = re[m["T"]]
    m = {k: (v[order] if k not in ("T",) and v is not None else v) for k, v in m.items()}
    pad4 = lambda a: np.concatenate([a, np.zeros((len(a), 1), a.dtype)], 1)  # noqa: E731
    P = q16((m["V"] - CTR) / BOX); J = np.argsort(-m["W"], 1)[:, :4]; w = np.take_along_axis(m["W"], J, 1); w[w < 0.015] = 0; w /= w.sum(1, keepdims=True); wi = np.rint(w * 255).astype(int); wi[:, 0] += 255 - wi.sum(1); J[wi == 0] = 0
    n = len(P); a = {
        "POSITION": g.acc(pad4(P).tobytes(), G.SHORT, n, "VEC3", 8, 34962, True, [int(x) for x in P.min(0)], [int(x) for x in P.max(0)]),
        "NORMAL": g.acc(pad4(q16(m["N"])).tobytes(), G.SHORT, n, "VEC3", 8, 34962, True),
        "TEXCOORD_0": g.acc(np.clip(np.rint(m["UV"] * 65535), 0, 65535).astype("<u2").tobytes(), G.USHORT, n, "VEC2", 4, 34962, True),
        "JOINTS_0": g.acc(J.astype(np.uint8).tobytes(), G.UBYTE, n, "VEC4", 4, 34962),
        "WEIGHTS_0": g.acc(wi.astype(np.uint8).tobytes(), G.UBYTE, n, "VEC4", 4, 34962, True)}
    if m.get("X") is not None:  # the cape's cut (u, v in metres / 1 m) and pin
        a["_CLOTH"] = g.acc(np.clip(np.rint(m["X"] * 65535), 0, 65535).astype("<u2").tobytes(), G.USHORT, n, "VEC4", 8, 34962, True)
    pr = {"attributes": a, "material": mat}; mesh = {"primitives": [pr]}
    if morphs:
        pr["targets"] = []
        for k, dl in morphs.items():
            dl = q16(dl[order] / BOX); nz = np.nonzero(np.abs(dl).max(1) > 1)[0]; nz = nz if len(nz) else np.array([0]); v = dl[nz]
            g.accs.append({"componentType": G.SHORT, "normalized": True, "count": n, "type": "VEC3", "min": [int(min(x, 0)) for x in v.min(0)], "max": [int(max(x, 0)) for x in v.max(0)],
                           "sparse": {"count": len(nz), "indices": {"bufferView": g.view(nz.astype("<u2").tobytes()), "componentType": G.USHORT}, "values": {"bufferView": g.view(v.tobytes())}}})
            pr["targets"].append({"POSITION": len(g.accs) - 1})
        mesh["extras"] = {"targetNames": list(morphs)}; mesh["weights"] = [0.0] * len(morphs)
    big = n > 65535; pr["indices"] = g.acc(T.astype("<u4" if big else "<u2").tobytes(), G.UINT if big else G.USHORT, T.size, "SCALAR", target=34963)
    g.meshes.append(mesh)
    return len(g.meshes) - 1, len(T)


def curl(m, bones, rest):
    """The skeleton has two bones a finger: the last joint bends as a morph (75° toward the palm), so a fist closes."""
    out = {}
    for s, sg in (("L", 1), ("R", -1)):
        d = np.zeros((len(m["V"]), 3))
        for f in ("index", "middle", "ring", "pinky"):
            j = bones.index(f"{f}_2_{s}"); a = rest[j]; k = m["W"][:, j] > 0.5; P = m["V"][k]; ax = unit(P[((P - a) @ [0, -1.0, 0]) > 0.6 * ((P - a) @ [0, -1.0, 0]).max()].mean(0) - a); t = (P - a) @ ax; ln = t.max(); c = a + ax * ln * 0.50
            b = -sg * np.radians(75) * np.clip((t / ln - 0.40) / 0.22, 0, 1); q = P - c; d[k] = np.stack([q[:, 0] * np.cos(b) - q[:, 1] * np.sin(b), q[:, 0] * np.sin(b) + q[:, 1] * np.cos(b), q[:, 2]], 1) - q
        out["curl_" + s] = d
    return out


def knee(m, bones, rest):
    """Skin weights alone flatten a cloth knee (the mean of two turns shrinks); these morphs, full at 110°, give the round back."""
    out = {}; a = np.radians(110)
    for s in "LR":
        c = rest[bones.index("shin_" + s)]; w = m["W"][:, bones.index("shin_" + s)]; q = m["V"] - c; co, si = np.cos(a), np.sin(a)
        rx = lambda y, z, co, si: (y * co - z * si, y * si + z * co)  # noqa: E731
        y1, z1 = rx(q[:, 1], q[:, 2], np.cos(a * w), np.sin(a * w)); A, B = 1 - w + w * co, w * si; det = A * A + B * B  # (undo the mean turn: [A -B; B A])
        d = np.stack([0 * w, (A * y1 + B * z1) / det - q[:, 1], (A * z1 - B * y1) / det - q[:, 2]], 1); d[(w < 0.01) | (w > 0.99)] = 0; out["knee_" + s] = d
    return out


def main(hid, src, out, only=None, name=None, hair=False):
    D = dict(np.load(src, allow_pickle=False)); os.makedirs(out, exist_ok=True); cache = os.path.join(os.path.dirname(src), f"tex_{name or hid}"); os.makedirs(cache, exist_ok=True)
    g = G.GLB(); rest, bones = D["meta|rest"], [str(b) for b in D["meta|bones"]]; par = __import__("humans").PARENTS; nodes = {}
    for b, p in zip(bones, rest):
        q = par[b]; nodes[b] = g.node(b, nodes[q] if q else None, translation=[round(float(x), 5) for x in (p - (rest[bones.index(q)] if q else 0))])
    ib = [[BOX, 0, 0, 0, 0, BOX, 0, 0, 0, 0, BOX, 0, *(float(x) for x in CTR - p), 1] for p in rest]
    sk = g.skin([nodes[b] for b in bones], ib); tris = {0: 0, 1: 0}; info = {}
    if hair:  # only the whole hair's shape, for the moment before the hat: it wears the hero's own hair map
        m = join(D, ["hair0", "strands"], "lo"); me, t = skinned(g, {k: m[k] for k in ("V", "N", "UV", "T", "W")}, g.add_pbr_material(name="hair")); g.node("hair_0", mesh=me, skin=sk, extras=dict(lod=0, mat="hair")); gz = gzip.compress(g.write(None, dict(tris=t)), 9, mtime=0); assert t <= 20000 and len(gz) < 5e5, (t, len(gz))
        open(os.path.join(out, f"hero_{hid.lower()}_hair.glb.gz"), "wb").write(gz); return print(hid, "hair: tris", t, "kB gz", len(gz) // 1024)
    have = {str(D[k]) for k in D if k.endswith("|mat")}
    for mat, n in MATS[hid].items():
        if mat not in have:
            continue
        f = os.path.join(cache, mat); new = only is None or mat in only or not os.path.exists(f + "_c.webp")
        if new:
            rgb, nm, orm, al = bake(D, hid, mat, n); qa, qn = QUALITY.get(mat, (86, 88)); lossless = mat == "cape"
            open(f + "_c.webp", "wb").write(webp(np.dstack([rgb, al]) if al is not None else rgb, qa, lossless))
            open(f + "_r.webp", "wb").write(webp(orm, 58 if n > 1024 else 78))
            if nm is not None:
                open(f + "_n.webp", "wb").write(webp(nm, qn))
        rd = lambda s: open(f + s, "rb").read() if os.path.exists(f + s) else None  # noqa: E731
        info[mat] = [len(rd(s) or b"") // 1024 for s in ("_c.webp", "_n.webp", "_r.webp")]
        mi = g.add_pbr_material(rd("_c.webp"), rd("_r.webp"), rd("_n.webp"), double_sided=mat in ALPHA | {"cape"}, name=mat)
        if mat in ALPHA:
            g.mats[mi].update(alphaMode="MASK", alphaCutoff=0.4)
        names = [k[:-4] for k in D if k.endswith("|mat") and str(D[k]) == mat]
        sheets = [x for x in names if f"{x}|lo|x_flat" in D]  # (cloth moves on its own: a mesh each)
        for lod in (0, 1):
            lv = ("lo", "far")[lod]
            for ns in [[x for x in names if x not in sheets], *([x] for x in sheets)]:
                ns = [x for x in ns if f"{x}|{lv}|V" in D]
                if not ns:
                    continue
                m = join(D, ns, lv); mo = None
                if lod == 0 and all(f"{x}|lo|src" in D for x in ns) and mat in ("head", "lash"):
                    sr = np.concatenate([D[f"{x}|lo|src"] for x in ns]); mo = {k[11:]: D[k][sr] for k in D if k.startswith("meta|morph_")}
                    if "blink" in mo:  # no face is even: his or her left lid hangs a hair lower (both still close fully)
                        lf = .06 * (m["V"][:, :1] > 0); m["V"] = m["V"] + lf * mo["blink"]; mo["blink"] = mo["blink"] * (1 - lf)
                if lod == 0 and mat == "limb":
                    mo = curl(m, bones, rest)
                if lod == 0 and mat == "silk" and ns[0] not in sheets:
                    mo = knee(m, bones, rest)
                m = {k: v for k, v in m.items() if k in ("V", "N", "UV", "T", "W")}
                if ns[0] in sheets and lod == 0:
                    fl, pn = D[ns[0] + "|lo|x_flat"], D[ns[0] + "|lo|x_pin"]; m["X"] = np.stack([fl[:, 0] + 0.5, -fl[:, 1], pn, 0 * pn], 1)
                me, t = skinned(g, m, mi, mo); tris[lod] += t
                g.node(f"{ns[0] if ns[0] in sheets else mat}_{lod}", mesh=me, skin=sk, extras=dict(lod=lod, mat=mat))
    raw = g.write(None, dict(hero=hid, scale=float(D["meta|scale"]), clasp=[float(x) for x in D["meta|clasp"]], tris=tris))
    gz = gzip.compress(raw, 9, mtime=0); p = os.path.join(out, f"{name or 'hero_' + hid.lower()}.glb.gz"); open(p, "wb").write(gz)
    print(hid, "tris", tris, "MB gz", round(len(gz) / 1e6, 2), "kB per map (colour, normal, orm)", info)


def check(path):
    """What can break: the skeleton must be the game's, the file within its budget, the flag's star a true one."""
    import json
    raw = gzip.open(path).read(); n = struct.unpack("<I", raw[12:16])[0]; J = json.loads(raw[20:20 + n]); B = raw[28 + n:]; chars = json.load(open(os.path.join(HERE, "../../../web/assets/game/chars/chars.json")))
    V = lambda i: J["bufferViews"][i]; blob = lambda i: B[V(i).get("byteOffset", 0):][:V(i)["byteLength"]]  # noqa: E731
    N = J["nodes"]; up = {c: i for i, q in enumerate(N) for c in q.get("children", [])}; js = J["skins"][0]["joints"]; assert [N[j]["name"] for j in js] == chars["bones"], "bone order"
    for j in js:
        p, i = np.zeros(3), j
        while i is not None:
            p += N[i].get("translation", [0, 0, 0]); i = up.get(i)
        assert np.abs(p - chars["bones_rest"][N[j]["name"]]).max() < 2e-3, ("rest place", N[j]["name"], p)
    t = J["asset"]["extras"]["tris"]; mb = os.path.getsize(path) / 1e6; assert t["0"] <= 42500 and 0 < t["1"] <= 12000 and mb <= 3.05, ("budget", t, mb)
    m = next(q for q in J["materials"] if q["name"] == "cape"); im = J["images"][J["textures"][m["pbrMetallicRoughness"]["baseColorTexture"]["index"]].get("source", 0)] if "source" in J["textures"][m["pbrMetallicRoughness"]["baseColorTexture"]["index"]] else J["images"][next(iter(J["textures"][m["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["extensions"].values()))["source"]]
    a = np.asarray(Image.open(io.BytesIO(blob(im["bufferView"]))).convert("RGB")).astype(int); s = a[..., 1] > 140; y, x = np.nonzero(s); c = np.array([x.mean(), y.mean()]); r = np.hypot(x - c[0], y - c[1]).max()
    assert abs(s.sum() / r ** 2 - 1.1226) < .03, ("star area", s.sum() / r ** 2)  # (a regular five-pointed star: 1.1226 r²)
    assert np.abs(a[y.min() - 40, int(c[0])] - [218, 37, 29]).max() <= 3 and np.abs(a[int(c[1]), int(c[0])] - [255, 255, 0]).max() <= 3, "flag colours"
    P = next(J["meshes"][q["mesh"]]["primitives"][0]["attributes"] for q in N if q.get("name") == "cape_0"); rd = lambda k, w: np.frombuffer(blob(J["accessors"][P[k]]["bufferView"]), "<u2").reshape(-1, w)[:, :2] / 65535  # noqa: E731
    d = rd("_CLOTH", 4) * [-1, 1] - rd("TEXCOORD_0", 2);  # (the map runs right to left, seen from behind)
    assert np.ptp(d, 0).max() < 2e-3, ("the map is not the cut: a stretched star", np.ptp(d, 0))
    print("check ok:", path.split("/")[-1], t, round(mb, 2), "MB")


if __name__ == "__main__":
    face = os.path.basename(sys.argv[2])[:-4] if "face" in sys.argv[2] else None  # (face_M_a.npz: a head alone, for the sheets)
    if "hair" in sys.argv[4:]:  # (from geo.py with HEAD=1)
        sys.exit(main(sys.argv[1], sys.argv[2], sys.argv[3], hair=True))
    main(sys.argv[1], sys.argv[2], sys.argv[3], set(sys.argv[4].split(",")) if len(sys.argv) > 4 else None, face)
    face or check(os.path.join(sys.argv[3], f"hero_{sys.argv[1].lower()}.glb.gz"))
