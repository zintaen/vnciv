"""The paint of a catalogue two-wheeler again, straight from its six pictures (the shipped model's own shape and texture layout stay).

  uv run --with numpy --with pillow python tools/vehicle_repaint.py --views <photoreal_3d/inputs> --out DIR honda_vision [...]

project_6view.py's clean-up rules painted what is grey or black on a white bike over in white up to a brightness, a height and a slope: hard-edged
blotches. Here every spot has the colour of the pictures that see it, weighed by how squarely they do, with the wheels and the bars in the way as they
are on the bike; what no picture sees has the colour of what lies next to it."""
import argparse
import gzip
import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools/blender/photoreal")]
import project_6view as p6  # noqa: E402

from tools.glbsplit import read_glb, write_glb  # noqa: E402

TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
LUM = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def accessor(j, data, i):
    a = j["accessors"][i]
    v, t = j["bufferViews"][a["bufferView"]], TYPES[a["componentType"]]
    k, at = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]], v.get("byteOffset", 0) + a.get("byteOffset", 0)
    step = v.get("byteStride") or k * np.dtype(t).itemsize
    x = np.ndarray((a["count"], k), t, data, at, (step, np.dtype(t).itemsize)).astype(np.float32 if t is not np.uint32 else np.int64)
    return x / np.iinfo(t).max if a.get("normalized") else x


def meshes(j, data):
    """Every primitive in the vehicle's own frame: (node name, places, normals, uv or None, triangles)."""
    out = []

    def turn(q):
        x, y, z, w = q
        return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])

    def visit(i, M):
        n = j["nodes"][i]
        L = np.eye(4)
        L[:3, :3] = turn(n.get("rotation", (0, 0, 0, 1))) * np.array(n.get("scale", (1, 1, 1)))
        L[:3, 3] = n.get("translation", (0, 0, 0))
        M = M @ L
        if "mesh" in n:
            for p in j["meshes"][n["mesh"]]["primitives"]:
                A = p["attributes"]
                P, N = accessor(j, data, A["POSITION"]), accessor(j, data, A["NORMAL"])
                N = N @ np.linalg.inv(M[:3, :3])
                out.append((n.get("name", ""), (P @ M[:3, :3].T + M[:3, 3]).astype(np.float32), (N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)).astype(np.float32),
                            accessor(j, data, A["TEXCOORD_0"]) if "TEXCOORD_0" in A else None, accessor(j, data, p["indices"]).astype(np.int64).reshape(-1, 3)))
        for c in n.get("children", ()):
            visit(c, M)

    for i in j["scenes"][j.get("scene", 0)]["nodes"]:
        visit(i, np.eye(4))
    return out


def view(path, vn):
    """A picture ready to be read from: its own colours a little inside its outline, spread outwards past it; where its outline is."""
    im = p6.normalize_view_orientation(p6.load_rgba(path), vn)
    on = im[:, :, 3] > 0.9
    ys, xs = np.where(on)
    rgb, _ = p6._dilate8(p6._erode4(on, 3), im[:, :, :3], 24)
    return rgb, p6._dilate8(on, im[:, :, :3], 2)[1].astype(np.float32), (xs.min(), ys.min(), xs.max(), ys.max())


def repaint(glb, views, size=2048):
    j, data = read_glb(glb)
    parts = [m for m in meshes(j, data) if "kickstand" not in m[0]]
    body = next(m for m in parts if m[3] is not None)
    V, T, n = np.concatenate([m[1] for m in parts]), [], 0
    for m in parts:
        T.append(m[4] + n)
        n += len(m[1])
    lo, hi = V.min(0), V.max(0)
    Z = p6._build_depth_buffers(V, np.concatenate(T).astype(np.int32), lo, hi, d_res=1024)
    P, N, cov, *_ = p6._rasterize_uv_atlas(body[1], body[2], np.c_[body[3][:, 0], 1 - body[3][:, 1]], body[4], size)
    ys, xs = np.where(cov)
    pts, nrm = P[ys, xs], N[ys, xs]
    rgb, w = np.zeros((len(ys), 3), np.float32), np.zeros(len(ys), np.float32)
    for vn in p6.VIEW_NAMES:
        img, on, (x0, y0, x1, y1) = view(views / f"{vn}.png", vn)
        u, v, depth, way = p6._view_coords_and_depth(pts, lo, hi, vn)
        su, sv = (x0 + u * (x1 - x0)) / (img.shape[1] - 1), (y0 + v * (y1 - y0)) / (img.shape[0] - 1)
        face = np.clip((nrm @ way - 0.2) / 0.8, 0, 1) ** 3 * (0.3 if vn == "bottom" else 1)
        k = np.where(depth <= p6._depth_sample_min(Z[vn], u, v) + 0.012, face, 0) * (p6._bilinear_sample(on, su, sv) > 0.5)
        rgb += p6._bilinear_sample(img, su, sv) * k[:, None]
        w += k
    seen = w > 0.004
    rgb[seen] /= w[seen, None]
    rgb[~seen] = p6._nearest_seen_rgb(pts, nrm, rgb, seen, ~seen)
    A = np.zeros((size, size, 3), np.float32)
    A[ys, xs] = rgb
    A = p6._dilate_atlas(A, cov, iters=24, fill_bg=ground(j, data))  # (the shipped sheet's own ground, its paint: from afar the pieces run into it)
    return j, data, A, cov, P, (lo, hi), float(seen.mean())


def ground(j, data):
    m = next(m for m in j["materials"] if "baseColorTexture" in m.get("pbrMetallicRoughness", {}))
    v = j["bufferViews"][j["images"][picture(j, m["pbrMetallicRoughness"]["baseColorTexture"])]["bufferView"]]
    return np.array(Image.open(io.BytesIO(data[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])).convert("RGB").getpixel((2, 2)), np.float32) / 255


def picture(j, t):
    t = j["textures"][t["index"]]
    return t.get("source", t.get("extensions", {}).get("EXT_texture_webp", {}).get("source"))


def sheets(A, cov, P, box):
    """Its roughness and metal from what the colour says it is: bright or coloured paint shines, black plastic and rubber do not."""
    lum, up = A @ LUM, np.clip((P[:, :, 1] - box[0][1]) / (box[1][1] - box[0][1]), 0, 1)
    paint = np.clip((np.maximum(lum, A.max(2) - A.min(2)) - 0.16) / 0.24, 0, 1)
    orm = np.stack([np.where(cov, 0.72 + 0.28 * np.sqrt(up), 1), 0.72 - 0.44 * paint, np.full(lum.shape, 0.03)], axis=-1).astype(np.float32)
    u8 = lambda x: np.clip(x * 255 + 0.5, 0, 255).astype(np.uint8)  # noqa: E731
    return {"baseColor": p6.encode_webp_bytes(u8(A), 92), "orm": p6.encode_webp_bytes(u8(p6._dilate_atlas(orm, cov, 16, np.array([1, 0.4, 0.03]))), 90, False), "normal": p6.encode_webp_bytes(p6._normal_from_height(lum, 0.9), 90, False)}


def with_sheets(j, data, new):
    """The same file with these pictures in place of its own."""
    m = next(m for m in j["materials"] if "baseColorTexture" in m.get("pbrMetallicRoughness", {}))
    by = {j["images"][picture(j, t)]["bufferView"]: new[k] for k, t in (("baseColor", m["pbrMetallicRoughness"]["baseColorTexture"]), ("orm", m["pbrMetallicRoughness"]["metallicRoughnessTexture"]), ("normal", m["normalTexture"]))}
    out = b""
    for i, v in enumerate(j["bufferViews"]):
        b = by.get(i) or data[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]]
        out += b"\0" * (-len(out) % 4)
        v.update(byteOffset=len(out), byteLength=len(b))
        out += b
    j["buffers"][0]["byteLength"] = len(out)
    return write_glb(j, out)


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("ids", nargs="+")
    a.add_argument("--views", type=Path, required=True)
    a.add_argument("--out", type=Path, required=True)
    a = a.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    for vid in a.ids:
        j, data, A, cov, P, box, seen = repaint(gzip.decompress((ROOT / f"web/assets/game/vehicles/veh-{vid}.glb.gz").read_bytes()), a.views / vid)
        g = gzip.compress(with_sheets(j, data, sheets(A, cov, P, box)), 9, mtime=0)
        (a.out / f"veh-{vid}.glb.gz").write_bytes(g)
        p6.save_debug_png(np.clip(A * 255, 0, 255).astype(np.uint8), a.out / f"{vid}.png")
        print(f"{vid}: {seen:.0%} of the paint seen in the pictures, {len(g)} B")
