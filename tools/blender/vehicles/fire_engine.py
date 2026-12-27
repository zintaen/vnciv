"""The fire engine: the Hino 500's own cab, frame and wheels (veh-truck_hino_500.glb.gz), its cargo box cut away, and on the
frame a body of its own: lockers with roller shutters, a pump panel at the rear, wheel arches, a ladder and a water gun on the roof.
The new body is one closed mesh by construction: a solid of cells between planes, of which only the outer faces are kept.
  uv run --with numpy --with pillow python tools/blender/vehicles/fire_engine.py   (writes the model, its manifest entry and its row in data/web-assets.json)
"""
import copy, gzip, hashlib, io, json, struct
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
VEH = ROOT / "web/assets/game/vehicles"
SRC, VID = "truck_hino_500", "truck_hino_fire"
LAMP = (0.5, 0.004, 0.004)
RED, WHITE, STEEL, SHADE, DARK = (0.62, 0.032, 0.02), (0.80, 0.80, 0.77), (0.46, 0.47, 0.48), (0.34, 0.35, 0.36), (0.16, 0.17, 0.18)  # (linear)
Z0, Z1, HW, Y0, Y1 = -4.12, 2.12, 1.2, 0.72, 2.86  # the body: rear, front, half width, floor, roof (m; z ahead, y up)
SILL = 0.42  # the lower edge of the tool boxes under the floor
ARCH = (-1.97, 0.66)  # the rear wheels' arch: middle z, half length
LOCKERS = [(1.98, 0.9), (0.78, -0.3), (-0.42, -1.31), (-1.43, -2.63), (-2.75, -3.94)]  # z of each side shutter, front to rear
SLATS = np.linspace(0.98, 2.34, 8)  # the shutters' slats, sill to head; every part shares these planes: each plane more cuts the whole body


def boxes():
    """(x0, x1, y0, y1, z0, z1, solid?, colour): painted in order, the later over the earlier."""
    D, IN = 0.035, 0.12  # (a shutter stands back in its frame so far; its slats reach in so far)
    B = [(-HW, HW, Y0, Y1, Z0, Z1, 1, RED), (-HW, HW, 0.86, SLATS[0], Z0, Z1, 1, WHITE)]
    for s in (1, -1):
        side = lambda a, b: (min(s * a, s * b), max(s * a, s * b))
        for a, b in LOCKERS:
            k0 = 2 if b < ARCH[0] + ARCH[1] and a > ARCH[0] - ARCH[1] else 0  # (over the wheels it is shorter)
            B.append((*side(HW - D, HW), SLATS[k0], SLATS[-1], b, a, 0, None))
            B += [(*side(HW - IN, HW - D), SLATS[k], SLATS[k + 1], b, a, 1, DARK if k == k0 else (STEEL, SHADE)[k % 2]) for k in range(k0, 7)]
        for a, b in ((Z1, ARCH[0] + ARCH[1]), (ARCH[0] - ARCH[1], Z0)):  # below the floor, before and behind the wheels: a plain line of tool boxes (what hangs under the Hino's frame is ragged)
            B.append((*side(0.42, HW - D), SILL, Y0, b, a, 1, DARK))
        B.append((*side(0.42, HW), Y0, SLATS[1], ARCH[0] - ARCH[1], ARCH[0] + ARCH[1], 0, None))  # the arch, a frame's width kept
        B.append((*side(HW - IN, HW - D), Y1, Y1 + 0.12, Z0 + D, Z1 - D, 1, STEEL))  # rail along the roof
    # rear: a shutter over the pump panel, and a step
    B += [(-0.62, 0.62, SLATS[0], SLATS[-1], Z0, Z0 + D, 0, None)] + [(-0.62, 0.62, SLATS[k], SLATS[k + 1], Z0 + D, Z0 + IN, 1, DARK if k == 0 else (STEEL, SHADE)[k % 2]) for k in range(7)]
    B += [(-1.08, 1.08, Y0, 0.86, Z0 - 0.06, Z0, 1, DARK)] + [(min(s * 0.86, s * 1.08), max(s * 0.86, s * 1.08), Y0, 0.86, Z0 - 0.08, Z0 - 0.06, 1, LAMP) for s in (1, -1)]  # (its tail lamps at the step's ends)
    # the roof: a ladder lying on it, and the water gun's stand with its barrel
    B += [(x, x + 0.06, Y1, Y1 + 0.12, -2.86, 0.9, 1, STEEL) for x in (0.2, 0.56)] + [(0.26, 0.56, Y1, Y1 + 0.06, z, z + 0.05, 1, STEEL) for z in np.linspace(-2.4, 0.5, 6)]
    B += [(-0.26, 0.06, Y1, Y1 + 0.12, 1.3, 1.62, 1, DARK), (-0.17, -0.03, Y1 + 0.12, Y1 + 0.3, 1.3, 1.45, 1, RED), (-0.17, -0.03, Y1 + 0.2, Y1 + 0.3, 1.45, 1.98, 1, STEEL)]
    return B


def solid(B):
    """Cells between all the planes → (triangles' corners [n, 3, 3], normals [n, 3], colours [n, 3])."""
    P = [np.unique(np.round([v for b in B for v in b[2 * a:2 * a + 2]], 4)) for a in range(3)]
    on = np.zeros([len(p) + 1 for p in P], bool)
    col = np.zeros([*on.shape, 3])
    for b in B:  # (cell k lies between planes k - 1 and k; an empty rim all round)
        s = tuple(slice(np.searchsorted(P[a], round(b[2 * a], 4)) + 1, np.searchsorted(P[a], round(b[2 * a + 1], 4)) + 1) for a in range(3))
        on[s] = bool(b[6])
        if b[6]:
            col[s] = b[7]
    T, N, C = [], [], []
    for a in range(3):
        u, v = (a + 1) % 3, (a + 2) % 3
        for d in (1, -1):
            out = on & ~np.roll(on, -d, a)
            for c in np.argwhere(out):
                w = P[a][c[a] - (0 if d > 0 else 1)]
                q = np.empty((4, 3)); q[:, a] = w
                q[:, u] = P[u][c[u] - 1 + np.array([0, 1, 1, 0])]; q[:, v] = P[v][c[v] - 1 + np.array([0, 0, 1, 1])]
                q = q if d > 0 else q[::-1]
                n = np.zeros(3); n[a] = d
                T += [q[[0, 1, 2]], q[[0, 2, 3]]]; N += [n, n]; C += [col[tuple(c)]] * 2
    return np.array(T), np.array(N), np.array(C)


def open_edges(T):
    """How many edges are not shared by exactly two triangles, once equal corners are one."""
    k = Counter()
    for t in np.round(T, 4):
        for i in range(3):
            a, b = tuple(t[i]), tuple(t[(i + 1) % 3])
            k[(a, b) if a < b else (b, a)] += 1
    return sum(v != 2 for v in k.values())


def read(j, raw, i):
    a = j["accessors"][i]; bv = j["bufferViews"][a["bufferView"]]
    ty, n = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]], {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    o, st, sz = bv.get("byteOffset", 0) + a.get("byteOffset", 0), bv.get("byteStride"), np.dtype(ty).itemsize * n
    st = st or sz
    b = np.frombuffer(raw, "u1", st * (a["count"] - 1) + sz, o)
    return np.lib.stride_tricks.as_strided(b, (a["count"], sz), (st, 1)).copy().view(ty).reshape(a["count"], n)


def main():
    raw = gzip.decompress((VEH / f"veh-{SRC}.glb.gz").read_bytes())
    n = struct.unpack("<I", raw[12:16])[0]; j = json.loads(raw[20:20 + n]); data = bytearray(raw[28 + n:])
    node = {x["name"].removeprefix(SRC + "_"): x for x in j["nodes"]}

    def add(arr, target=None):
        while len(data) % 4: data.append(0)
        b = arr.tobytes() if hasattr(arr, "tobytes") else arr
        j["bufferViews"].append({"buffer": 0, "byteOffset": len(data), "byteLength": len(b), **({"target": target} if target else {})}); data.extend(b)
        return len(j["bufferViews"]) - 1

    def acc(arr, ct, ty, norm=False, box=False):
        j["accessors"].append({"bufferView": add(arr, 34963 if ty == "SCALAR" else 34962), "componentType": ct, "count": len(arr), "type": ty, **({"normalized": True} if norm else {}),
                               **({"min": arr.min(0).tolist(), "max": arr.max(0).tolist()} if box else {})})
        return len(j["accessors"]) - 1
    # the cab and the frame stay, the cargo box goes: triangles wholly behind the cab and above the frame
    body = node["body"]; prim = j["meshes"][body["mesh"]]["primitives"][0]
    V = read(j, data, prim["attributes"]["POSITION"]).astype(float) * body["scale"] + body["translation"]
    I = read(j, data, prim["indices"]).reshape(-1, 3).astype(int)
    c = V[I]; keep = ~((c[:, :, 2] < 2.3).all(1) & (c[:, :, 1].max(1) > 0.98) | (c[:, :, 2] < 1.9).all(1) & (np.abs(c[:, :, 0]).max(1) > 1.12))
    x, y, z = np.abs(c[:, :, 0]), c[:, :, 1], c[:, :, 2]
    keep &= ~((x < 1.05) & (y > Y0 + 0.02) & (z > Z0 + 0.13) & (z < Z1 - 0.02) & ~((x > 0.4) & (y < SLATS[1] + 0.02) & (np.abs(z - ARCH[0]) < ARCH[1] + 0.02))).all(1)  # (inside the new body: never seen)
    keep &= ~((x > 0.25) & (y < Y0 + 0.03) & (z > Z0 - 0.1) & (z < Z1 + 0.02)).all(1)  # (behind and under the tool boxes, and the torn mudguards)
    I2 = I[keep]; prim["indices"] = acc(I2.reshape(-1, 1).astype("<u2"), 5123, "SCALAR")
    # its white paint turns red in the picture: the texels the cab's own triangles use, light and without colour, not the lamps nor the badge
    im = j["images"][j["textures"][j["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]]; bv = j["bufferViews"][im["bufferView"]]
    pic = np.asarray(Image.open(io.BytesIO(bytes(data[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]))).convert("RGB")).astype(float) / 255
    H, W = pic.shape[:2]; UV = read(j, data, prim["attributes"]["TEXCOORD_0"]) / 65535 * [W, H]
    mask = np.zeros((H, W), bool); m = V[I2].mean(1)
    lamp = (m[:, 2] > 3.7) & (np.abs(np.abs(m[:, 0]) - 0.78) < 0.34) & (np.abs(m[:, 1] - 0.95) < 0.2); badge = (m[:, 2] > 3.95) & (np.abs(m[:, 0]) < 0.3) & (np.abs(m[:, 1] - 1.16) < 0.17)
    for t in UV[I2[(m[:, 2] > 2.0) & (m[:, 1] > 0.5) & ~lamp & ~badge]]:
        x0, y0 = np.floor(t.min(0)).astype(int) - 1; x1, y1 = np.ceil(t.max(0)).astype(int) + 2
        X, Y = np.meshgrid(np.arange(max(x0, 0), min(x1, W)) + 0.5, np.arange(max(y0, 0), min(y1, H)) + 0.5)
        a, b, d = t; det = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1])
        if abs(det) < 1e-6 or not X.size: continue
        p = ((X - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (Y - a[1])) / det; q = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / det
        mask[max(y0, 0):min(y1, H), max(x0, 0):min(x1, W)] |= (p > -0.4) & (q > -0.4) & (p + q < 1.4)
    hi, lo = pic.max(2), pic.min(2); soft = np.clip((hi - 0.42) / 0.16, 0, 1) * np.clip((0.2 - (hi - lo)) / 0.06, 0, 1) * mask
    red = np.array([0.70, 0.155, 0.125]) * np.clip(hi / 0.86, 0, 1.15)[..., None]  # (sRGB of RED, its own light and shade kept)
    out = io.BytesIO(); Image.fromarray((np.clip(pic * (1 - soft[..., None]) + red * soft[..., None], 0, 1) * 255).round().astype("u1")).save(out, "WEBP", quality=90)
    im["bufferView"] = add(out.getvalue())
    # the new body
    T, N, C = solid(boxes()); bad = open_edges(T); assert bad == 0, f"{bad} open edges"
    lo_, hi_ = T.reshape(-1, 3).min(0), T.reshape(-1, 3).max(0); mid, sc = (lo_ + hi_) / 2, (hi_ - lo_) / 2 / 32767
    key = np.concatenate([np.round(T, 4).reshape(-1, 3), np.repeat(N, 3, 0), np.repeat(C, 3, 0)], 1); u, idx = np.unique(key, axis=0, return_inverse=True)
    pos = np.zeros((len(u), 4), "<i2"); pos[:, :3] = np.round((u[:, :3] - mid) / sc); nor = np.zeros((len(u), 4), "i1"); nor[:, :3] = u[:, 3:6] * 127
    rgb = np.full((len(u), 4), 255, "u1"); rgb[:, :3] = np.round(u[:, 6:9] * 255); rm = np.zeros((len(u), 4), "u1"); steel = np.ptp(u[:, 6:9], 1) < 0.05
    rm[:, 0] = np.where(steel, 110, 80); rm[:, 1] = np.where(steel & (u[:, 6] > 0.3) & (u[:, 6] < 0.6), 150, 0)  # (rough, metal)

    def stride(arr, ct, ty, norm, box=False):
        k = acc(arr, ct, ty, norm); j["bufferViews"][j["accessors"][k]["bufferView"]]["byteStride"] = 4 * (2 if ct == 5122 else 1)
        if box: j["accessors"][k].update(min=arr[:, :3].min(0).tolist(), max=arr[:, :3].max(0).tolist())
        return k
    j["meshes"].append({"name": f"geo_{SRC}_kit", "primitives": [{"attributes": {"POSITION": stride(pos, 5122, "VEC3", False, True), "NORMAL": stride(nor, 5120, "VEC3", True), "COLOR_0": stride(rgb, 5121, "VEC4", True), "_RM": stride(rm, 5121, "VEC2", True)}, "indices": acc(idx.reshape(-1, 1).astype("<u2"), 5123, "SCALAR")}]})
    j["nodes"].append({"name": f"{SRC}_kit", "mesh": len(j["meshes"]) - 1, "translation": mid.tolist(), "scale": sc.tolist(), "extras": {"part": "body", "tint": []}})
    gone = {k for k, x in enumerate(j["nodes"]) if x["name"].startswith(SRC + "_trunk")}
    j["nodes"][0]["children"] = [k for k in j["nodes"][0]["children"] if k not in gone] + [len(j["nodes"]) - 1]
    # what nothing points at any more goes too: nodes, accessors, bytes
    at = {k: i for i, k in enumerate(k for k in range(len(j["nodes"])) if k not in gone)}
    j["nodes"] = [{**x, **({"children": [at[k] for k in x["children"]]} if "children" in x else {})} for k, x in enumerate(j["nodes"]) if k not in gone]
    pr = [p for me in j["meshes"] for p in me["primitives"]]; use = sorted({i for p in pr for i in [*p["attributes"].values(), p["indices"]]}); am = {k: i for i, k in enumerate(use)}
    for p in pr: p["attributes"] = {k: am[v] for k, v in p["attributes"].items()}; p["indices"] = am[p["indices"]]
    j["accessors"] = [j["accessors"][k] for k in use]; bvs = sorted({a["bufferView"] for a in j["accessors"]} | {i["bufferView"] for i in j["images"]}); new, blob = [], bytearray()
    for k in bvs:
        v = dict(j["bufferViews"][k]); o = v.get("byteOffset", 0)
        while len(blob) % 4: blob.append(0)
        v["byteOffset"] = len(blob); blob.extend(data[o:o + v["byteLength"]]); new.append(v)
    bm = {k: i for i, k in enumerate(bvs)}; j["bufferViews"] = new
    for x in [*j["accessors"], *j["images"]]: x["bufferView"] = bm[x["bufferView"]]
    while len(blob) % 4: blob.append(0)
    j["buffers"] = [{"byteLength": len(blob)}]; js = json.dumps(j, ensure_ascii=False, separators=(",", ":")).replace(SRC, VID).encode(); js += b" " * (-len(js) % 4)
    glb = struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(blob)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(blob), b"BIN\0") + blob
    gz = gzip.compress(glb, 9, mtime=0); rel = f"veh-{VID}.glb.gz"; (VEH / rel).write_bytes(gz)
    tris = sum(j["accessors"][p["indices"]]["count"] for p in pr) // 3
    man = json.loads((VEH / "manifest.json").read_text()); base = man["vehicles"][SRC]; e = copy.deepcopy(base); was = man["vehicles"].get(VID)
    assert tris <= base["tris"] and len(gz) <= base["bytes"] * 1.05, (tris, len(gz))
    for k in ("base", "edit"): e.pop(k, None)
    top = float(max(hi_[1], 2.4)); e.update(id=VID, file=rel, bytes=len(gz), glb_bytes=len(glb), fit=len(gz), name="Xe chữa cháy (Hino 500)", era="Hiện đại", pdf_section="3.2 Xe chữa cháy", chassis="truck_fire", tris=tris, verts=sum(j["accessors"][p["attributes"]["POSITION"]]["count"] for p in pr),
             joints=[q for q in e["joints"] if q["joint"] != "trunk"], paints=[{"name": "Đỏ chữa cháy", "code": "", "hex": "#b3261e", "finish": "solid"}], colors=["#b3261e"], vn_law_class="oto_chuyen_dung", vn_law_sub="Xe chữa cháy", has_6view=False, ref_sheet=None, ref_exact=False)
    e["lamps"] = {**e["lamps"], "tail": [0.97, 0.79, round(Z0 - 0.08, 4), 0.2, 0.12]}
    e["dims_m"] = [e["dims_m"][0], e["dims_m"][1], round(top, 2)]; e["bbox_max"][1] = round(top, 4); e["actual_size"][1] = round(top, 3); man["vehicles"][VID] = e
    pack = man["packs"][e["pack"]]
    if VID not in pack["ids"]: pack["ids"].append(VID); pack["count"] += 1; man["total_vehicles"] += 1
    for d, k in ((pack, "bytes"), (man, "total_bytes")): d[k] += len(gz) - (was or {}).get("bytes", 0)
    if "glb_bytes" in pack: pack["glb_bytes"] += len(glb) - (was or {}).get("glb_bytes", 0)
    print(f"{VID}: {tris} triangles ({base['tris']} the Hino), new body {len(T)} closed, {len(gz)} bytes ({base['bytes']})")
    return man, gz, rel


if __name__ == "__main__":
    man, gz, rel = main()
    (VEH / "manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=1))
