"""Clean windows and wing mirrors on a finished car (web/assets/game/vehicles/veh-car_*.glb.gz), outside Blender.

The generated body carries the photo's windows in its picture, sharp and in the right place; which triangles are see-through
was guessed triangle by triangle, so the glass ended in teeth and in the wrong place. Here the outline is read off the picture
as it lies on the body (four flat views: windscreen, rear window, both sides), smoothed, and the triangles are cut along it.
The generated mirrors are crumpled lumps: they go, and a plain housing with its glass on a black foot stands there instead.

    uv run --no-project --with numpy --with scipy --with opencv-python-headless --with pillow python tools/blender/vehicles/windows.py --out DIR car_hyundai_accent ...
    ... windows.py --write --src DIR bus_hino_rk ...  # the buses (bus_windows: upright sides), from the files as built, when named
    ... windows.py --write [ids]      # every car (or these) in place, with the manifest's sizes; last step after a rebuild and fit.py
    ... windows.py --sheet x.jpg ids  # what was read: the views, the outline in green"""
import argparse
import gzip
import io
import json
import struct
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.spatial import cKDTree

DIR = Path(__file__).resolve().parents[3] / "web/assets/game/vehicles"
PX = 0.006  # m, a pixel of the flat views
SEAL, PILLAR = 0.012, 0.045  # m: how far inside the dark edge the glass starts; half of the post between two doors
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


# --- the file -----------------------------------------------------------------------------------------------------------
def load(path):
    b = path.read_bytes()
    b = gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b
    n = struct.unpack("<I", b[12:16])[0]
    return json.loads(b[20:20 + n]), b[28 + n:]


def view(j, B, i):
    v = j["bufferViews"][i]
    return B[v.get("byteOffset", 0):][:v["byteLength"]]


def accessor(j, B, i):
    a = j["accessors"][i]
    v, t, c = j["bufferViews"][a["bufferView"]], np.dtype(CT[a["componentType"]]), NC[a["type"]]
    st = v.get("byteStride") or t.itemsize * c
    raw = np.frombuffer(B, t, offset=v.get("byteOffset", 0) + a.get("byteOffset", 0), count=(st * (a["count"] - 1)) // t.itemsize + c)
    x = np.lib.stride_tricks.as_strided(raw, (a["count"], c), (st, t.itemsize)).astype(np.float64)
    return np.maximum(x / np.iinfo(t).max, -1) if a.get("normalized") else x


def picture(j, B):
    t = j["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    return np.asarray(Image.open(io.BytesIO(view(j, B, j["images"][j["textures"][t]["source"]]["bufferView"]))).convert("RGB")) / 255.0


def parts(j, B):
    """part name -> its triangles as corners: P, N, C, UV (n, 3, k), in the car's frame."""
    up = {c: i for i, n in enumerate(j["nodes"]) for c in n.get("children", [])}
    out = {}
    for i, n in enumerate(j["nodes"]):
        name = n.get("extras", {}).get("part", "")
        if "mesh" not in n or not (name in ("body", "glass") or name.endswith(("_pbr", "_glass"))):
            continue
        p = j["meshes"][n["mesh"]]["primitives"][0]
        A, off, k = p["attributes"], np.zeros(3), up.get(i)
        while k is not None:
            off = off + j["nodes"][k].get("translation", [0, 0, 0])
            k = up.get(k)
        T = accessor(j, B, p["indices"]).astype(int).reshape(-1, 3)
        P = accessor(j, B, A["POSITION"]) * n.get("scale", [1] * 3) + n.get("translation", [0] * 3) + off
        out[name] = {"node": i, "off": off, "P": P[T], "N": accessor(j, B, A["NORMAL"])[T], "C": accessor(j, B, A["COLOR_0"])[T], "UV": accessor(j, B, A["TEXCOORD_0"])[T]}
    return out


def save(j, B, done, path):
    """The file again with the meshes of `done` (as parts() gives them) in place of the old ones."""
    views = [view(j, B, i) for i in range(len(j["bufferViews"]))]
    meta = [{k: v for k, v in bv.items() if k not in ("byteOffset", "byteLength", "buffer")} for bv in j["bufferViews"]]
    dead = set()
    for m in done.values():
        n = j["nodes"][m["node"]]
        prim = j["meshes"][n["mesh"]]["primitives"][0]
        P = m["P"].reshape(-1, 3) - m["off"]
        lo, hi = P.min(0), P.max(0)
        mid, sc = (lo + hi) / 2, np.maximum((hi - lo) / 2, 1e-6) / 32767
        N = m["N"].reshape(-1, 3)
        N = N / np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
        row = np.concatenate([np.round((P - mid) / sc), np.round(N * 127), np.round(np.clip(m["C"].reshape(-1, 4), 0, 1) * 255), np.round(np.clip(m["UV"].reshape(-1, 2), 0, 1) * 65535)], 1).astype(np.int32)
        U, ix = np.unique(row, axis=0, return_inverse=True)
        ix = ix.reshape(-1, 3)
        ix = ix[(ix[:, 0] != ix[:, 1]) & (ix[:, 1] != ix[:, 2]) & (ix[:, 0] != ix[:, 2])]
        n["translation"], n["scale"] = mid.tolist(), sc.tolist()
        for key, cols, t, pad in (("POSITION", slice(0, 3), np.int16, 1), ("NORMAL", slice(3, 6), np.int8, 1), ("COLOR_0", slice(6, 10), np.uint8, 0), ("TEXCOORD_0", slice(10, 12), np.uint16, 0), (None, None, None, 0)):
            a = j["accessors"][prim["indices"] if key is None else prim["attributes"][key]]
            dead.add(a["bufferView"])
            if key is None:
                t = np.uint16 if len(U) < 65535 else np.uint32
                views.append(ix.astype(t).tobytes())
                meta.append({"target": 34963})
                a.update(componentType=5123 if t is np.uint16 else 5125, count=ix.size)
            else:
                v = U[:, cols].astype(t)
                if pad:
                    v = np.concatenate([v, np.zeros((len(v), 1), t)], 1)
                views.append(v.tobytes())
                meta.append({"byteStride": v.shape[1] * v.itemsize, "target": 34962})
                a["count"] = len(U)
                if key == "POSITION":
                    a["min"], a["max"] = U[:, :3].min(0).tolist(), U[:, :3].max(0).tolist()
            a["bufferView"] = len(views) - 1
            a.pop("byteOffset", None)
    live = [i for i in range(len(views)) if i not in dead]
    new, blob, bvs = {o: i for i, o in enumerate(live)}, b"", []
    for i in live:
        blob += b"\0" * (-len(blob) % 4)
        bvs.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(views[i]), **meta[i]})
        blob += views[i]
    blob += b"\0" * (-len(blob) % 4)
    for a in j["accessors"] + j.get("images", []):
        if "bufferView" in a:
            a["bufferView"] = new[a["bufferView"]]
    j["bufferViews"], j["buffers"] = bvs, [{"byteLength": len(blob)}]
    js = json.dumps(j, separators=(",", ":"), ensure_ascii=False).encode()
    js += b" " * (-len(js) % 4)
    glb = struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(blob)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(blob), b"BIN\0") + blob
    gz = gzip.compress(glb, 9, mtime=0)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(gz)
    tmp.replace(path)
    acc = [(j["accessors"][p["attributes"]["POSITION"]]["count"], j["accessors"][p["indices"]]["count"] // 3) for m in j["meshes"] for p in m["primitives"]]
    return {"bytes": len(gz), "glb_bytes": len(glb), "verts": sum(a for a, _ in acc), "tris": sum(b for _, b in acc)}


# --- the four flat views ------------------------------------------------------------------------------------------------
class View:
    """A plane the body is seen on: u to the right, v up, n toward the eye, about c; its picture, depth and (later) phi:
    metres inside (+) or outside (-) the glass."""

    def __init__(self, c, u, v, half_u, v0, v1, facing):
        self.c, self.u, self.v, self.n = np.asarray(c, float), np.asarray(u, float), np.asarray(v, float), np.cross(u, v)
        self.hu, self.v0, self.v1, self.facing = half_u, v0, v1, facing
        self.low = None
        self.W, self.H = int(2 * half_u / PX), int((v1 - v0) / PX)

    def at(self, X):
        Y = X - self.c
        return (Y @ self.u + self.hu) / PX, (self.v1 - Y @ self.v) / PX, Y @ self.n

    def look(self, tris, tex):
        im, dep = np.full((self.H, self.W, 3), np.nan), np.full((self.H, self.W), -np.inf)
        for P, N, UV in tris:
            q = N.mean(1) @ self.n > self.facing
            P, UV = P[q], UV[q]
            if not len(P):
                continue
            e = np.clip(np.ceil(np.max([np.linalg.norm(P[:, a] - P[:, b], axis=1) for a, b in ((0, 1), (1, 2), (2, 0))], 0) / PX * 1.5), 1, 80)
            for k in np.unique(e).astype(int):
                a, b = np.meshgrid(range(k + 1), range(k + 1))
                a, b = a[a + b <= k] / k, b[a + b <= k] / k
                bc = np.stack([1 - a - b, a, b], 1)
                X, t = (np.einsum("sk,tkc->tsc", bc, v[e == k]).reshape(-1, v.shape[2]) for v in (P, UV))
                x, y, d = self.at(X)
                x, y = x.astype(int), y.astype(int)
                s = (x >= 0) & (x < self.W) & (y >= 0) & (y < self.H)
                x, y, d, t = x[s], y[s], d[s], t[s]
                o = np.argsort(d)
                x, y, d, t = x[o], y[o], d[o], t[o]
                s = d >= dep[y, x]
                x, y, d, t = x[s], y[s], d[s], t[s]
                dep[y, x] = d
                im[y, x] = tex[np.clip((t[:, 1] * tex.shape[0]).astype(int), 0, tex.shape[0] - 1), np.clip((t[:, 0] * tex.shape[1]).astype(int), 0, tex.shape[1] - 1)]
        self.im, self.dep = im, dep
        return self

    def value(self, X):
        """phi at the points X, -1 where they lie off the pane (a seat behind it, a spare wheel before it)."""
        x, y, d = self.at(X)
        q = [y - 0.5, x - 0.5]
        f = nd.map_coordinates(self.phi, q, order=1, mode="nearest")
        return np.where(np.abs(d - nd.map_coordinates(self.near, q, order=1, mode="nearest")) < 0.09, f, -1.0)

    def ready(self, posts=()):
        """The outline as a distance, the posts between the doors left out, and the pane's smooth surface."""
        M = self.mask.copy()
        f = nd.gaussian_filter(np.minimum(signed(M), 0.2), 2.5) - SEAL
        x = np.arange(self.W) + 0.5
        for p in posts:
            f = np.minimum(f, np.abs(x - p)[None] * PX - PILLAR)
        self.phi = f
        d = np.where(np.isfinite(self.dep) & (self.dep > -5), self.dep, np.nan)
        blur = lambda a, w, r: nd.gaussian_filter(np.where(w, a, 0), r) / np.maximum(nd.gaussian_filter(w.astype(float), r), 1e-6)  # noqa: E731
        w = M & ~np.isnan(d)
        a = blur(np.nan_to_num(d), w, 14)
        for _ in range(2):  # (wipers and dents out of the mean)
            w = w & (np.abs(np.nan_to_num(d) - a) < 0.02)
            a = blur(np.nan_to_num(d), w, 8)
        self.pane = a
        w = np.clip(f / 0.05, 0, 1)
        self.hold = w * w * (3 - 2 * w)  # how firmly the pane's surface holds there
        if self.low is not None:  # the foot of the windscreen, on both sides of its edge
            y, side = np.arange(self.H)[:, None], signed(np.repeat(M.any(0)[None], self.H, 0))
            self.hold = np.maximum(self.hold, np.clip(1.3 - np.abs(y - self.low) * PX / 0.07, 0, 1) * np.clip(side / 0.08, 0, 1))
        self.near = np.where(M, a, np.nan_to_num(d, nan=-9.0))
        return self


def disk(r):
    k = int(round(r / PX))
    y, x = np.ogrid[-k:k + 1, -k:k + 1]
    return (x * x + y * y <= k * k).astype(np.uint8)


def black_on(c):
    """The corner colour that makes a spot of the picture with colour c a neutral near-black (both are multiplied)."""
    return np.append(np.clip(0.006 / np.maximum(np.asarray(c, float), 0.2) ** 2.2, 0, 1), 0)


def is_paint(im, paint):
    """The body's own colour, lighter or darker as it is lit."""
    c = np.nan_to_num(im, nan=9.0)
    k = (0.8, 1.2) if paint.max() < 0.35 else (0.55, 1.35) if np.ptp(paint) > 0.15 else (0.84, 1.2)
    t = np.clip(c @ paint / (paint @ paint), *k)
    return np.linalg.norm(c - t[..., None] * paint, axis=2) < (0.035 if paint.max() < 0.35 else 0.09)


def grown(im, inner, maybe, paint):
    """The window in the picture: GrabCut from a part that is glass for certain and a wider one that may be."""
    own = is_paint(im, paint)
    if paint.max() >= 0.35 or (own & inner).sum() < 0.5 * inner.sum():
        inner = inner & ~own
    m = np.where(inner, cv2.GC_FGD, np.where(maybe, np.where(own, cv2.GC_PR_BGD, cv2.GC_PR_FGD), cv2.GC_BGD)).astype(np.uint8)
    m[np.isnan(im[..., 0])] = cv2.GC_BGD
    if paint.max() >= 0.35:
        m[own & (np.nan_to_num(im).max(2) > 0.8 * paint.max())] = cv2.GC_BGD
    a = np.nan_to_num(im)
    a = a ** (0.55 if paint.max() < 0.35 else 1.0)  # (a black car: the dark tones apart)
    a = cv2.bilateralFilter((a * 255).astype(np.uint8)[..., ::-1].copy(), 7, 30, 5)
    c = np.nan_to_num(im)
    m[(c[..., 0] > 0.3) & (c[..., 0] > 2.2 * np.maximum(c[..., 1], c[..., 2]))] = cv2.GC_BGD  # (tail lamps)
    if not (m == cv2.GC_FGD).any():
        return np.zeros(inner.shape, bool)
    cv2.grabCut(a, m, None, np.zeros((1, 65)), np.zeros((1, 65)), 5, cv2.GC_INIT_WITH_MASK)
    return (m == cv2.GC_FGD) | (m == cv2.GC_PR_FGD)


def smooth(M, r_close, r_open, frac):
    """The areas of M as smooth shapes: glints and gaps closed, thin seams and wipers cut off, small ones left out."""
    k = 40
    Q = np.pad(M, k).astype(np.uint8)
    Q = cv2.morphologyEx(Q, cv2.MORPH_OPEN, disk(0.012))
    Q = nd.binary_fill_holes(cv2.morphologyEx(Q, cv2.MORPH_CLOSE, disk(r_close))).astype(np.uint8)
    Q = cv2.morphologyEx(Q, cv2.MORPH_OPEN, disk(r_open))[k:-k, k:-k]
    lab, n = nd.label(Q)
    if n:
        area = nd.sum(Q, lab, range(1, n + 1))
        Q = np.isin(lab, [i + 1 for i in range(n) if area[i] >= frac * area.max()])
    return Q.astype(bool)


def signed(M):
    """Metres inside (+) or outside (-) of M."""
    return (nd.distance_transform_edt(M) - nd.distance_transform_edt(~M)) * PX


def profile(shell, L, tex):
    """The car's middle line seen from the side: z every 2 cm and the height there, 30 cm more at each end."""
    v = View([0, 0, 0], [0, 0, 1], [1, 0, 0], L / 2 + 0.3, 0.1, 0.3, 0.02).look(shell, tex)
    z, y = (np.arange(v.W) + 0.5) * PX - v.hu, np.median(np.maximum(v.dep, -1), 0)
    q = np.arange(z[0], z[-1], 0.02)
    return q, nd.gaussian_filter1d(nd.median_filter(np.interp(q, z, y), 5), 1.5)


def screens(shell, L, tex, belt):
    """(z of the foot, z of the head, y, y) of the windscreen and of the rear window: from the roof down the middle line,
    from where it falls to where it flattens out (a bonnet, a boot) or passes the side windows' sill."""
    z, y = profile(shell, L, tex)
    mid = np.abs(z) < L * 0.3
    roof = y[mid].max()
    out = []
    for step in (1, -1):
        k = [i for i in range(len(z)) if y[i] > roof - (0.05 if step > 0 else 0.1) and abs(z[i]) < L * 0.47]
        a = max(k) if step > 0 else min(k)
        b = a
        while 12 < b < len(z) - 13 and y[b] > belt - (0.2 if step > 0 else 0.05):
            if y[b] < belt + 0.45 * (roof - belt) and y[b] - y[b + 10 * step] < 0.045:  # (0.2 m that hardly falls)
                break
            b += step
        if abs(z[b] - z[a]) < 0.02:
            b = a + step
        out.append((float(z[b]), float(z[a]), float(y[b]), float(y[a])))
    return out


def even_top(M):
    """What sticks up over the even curve of a pane's upper edge (a camera's box, a dark sunroof) is cut off."""
    c = np.nonzero(M.any(0))[0]
    if len(c) < 40:
        return M
    top = M[:, c].argmax(0).astype(float)
    x = (c - M.shape[1] / 2) / M.shape[1]
    w = np.abs(x) < np.abs(x).max() * 0.86
    for _ in range(6):  # (the lower envelope counts: only bumps are left out)
        k = np.polyfit(x[w] ** 2, top[w], 1)
        w &= top > np.polyval(k, x ** 2) - 0.015 / PX
        if w.sum() < 20:
            return M
    if k[0] > 0.03 / PX:  # (corners never hang: the bump is the wide part, the edge is where the corners are)
        k = np.array([0, np.median(top[(np.abs(x) > np.abs(x).max() * 0.55) & (np.abs(x) < np.abs(x).max() * 0.88)])])
    return M & (np.arange(M.shape[0])[:, None] > np.polyval(k, ((np.arange(M.shape[1]) - M.shape[1] / 2) / M.shape[1]) ** 2) - 0.008 / PX)


# Where picture and paint are too much alike, the outline was drawn by hand on the flat view (tools: --sheet, a grid of
# 0.1 m). "side": rings of (z, y) in the car's frame; "front", "rear": the ring's right half as (x, metres up the plane)
# from the top's middle to the foot's middle, mirrored; [] means: no window there.
HAND = json.loads(p.read_text()) if (p := Path(__file__).with_name("windows_hand.json")).exists() else {}


def drawn(v, rings, half):
    """The mask of hand-drawn rings on view v."""
    M = np.zeros((v.H, v.W), np.uint8)
    for r in rings:
        r = np.array(r, float)
        if half:
            r = np.concatenate([r, (r * [-1, 1])[::-1]]) if r[:, 0].min() >= 0 else r  # (a ring over the middle is whole)
            q = np.stack([(r[:, 0] + v.hu) / PX, (v.v1 - r[:, 1]) / PX], 1)
        else:
            q = np.stack([(r[:, 0] * v.u[2] + v.hu) / PX, (v.v1 - r[:, 1]) / PX], 1)
        cv2.fillPoly(M, [np.round(q).astype(np.int32)], 1)
    M = nd.gaussian_filter(M.astype(float), 3) > 0.5  # (rounded corners)
    return M


def windows(pp, tex, size, vid=""):
    """-> {front, rear, left, right: View with phi (metres inside the glass)}, the paint's colour. The outline of each window, read from
    the picture on the body."""
    cv2.setRNGSeed(1)  # (GrabCut starts by chance: the same car, the same outline)
    W, H, L = size
    shell = [(m["P"], m["N"], m["UV"]) for m in pp.values()]
    views = {}
    G = np.concatenate([m["P"].mean(1) for k, m in pp.items() if k.endswith("glass")])
    sides = {s: View([0, 0, 0], [0, 0, -s], [0, 1, 0], L / 2, H * 0.35, H + 0.02, 0.45).look(shell, tex) for s in (1, -1)}
    masks = {}
    low = np.concatenate([v.im[int(v.H * 0.6):int(v.H * 0.85), int(v.W * 0.35):int(v.W * 0.65)].reshape(-1, 3) for v in sides.values()])
    paint = np.nanmedian(low, 0)
    for s, v in sides.items():
        old = np.zeros((v.H, v.W), bool)
        q = G[(G[:, 0] * s > 0.3)]
        x, y, _ = v.at(q)
        old[np.clip(y.astype(int), 0, v.H - 1), np.clip(x.astype(int), 0, v.W - 1)] = True
        old = cv2.morphologyEx(old.astype(np.uint8), cv2.MORPH_CLOSE, disk(0.06)).astype(bool)
        solid = nd.binary_fill_holes(~np.isnan(v.im[..., 0]))
        yy = v.v1 - (np.mgrid[0:v.H, 0:v.W][0] + 0.5) * PX
        belt = np.percentile(q[:, 1], 3) if len(q) else H * 0.6
        head = nd.distance_transform_edt(solid) * PX
        inner = nd.binary_erosion(old & (head > 0.13) & (yy > belt + 0.05), disk(0.03).astype(bool))
        z = (v.hu - (np.mgrid[0:v.H, 0:v.W][1] + 0.5) * PX) * s
        zz = q[:, 2] if len(q) else np.zeros(1)
        maybe = solid & (head > 0.02) & (yy > belt - 0.08) & (z > np.percentile(zz, 1) - 0.25) & (z < np.percentile(zz, 99) + 0.3)
        v.seed, v.may = inner, maybe
        masks[s] = grown(v.im, inner, maybe, paint)
    both = masks[1] | masks[-1][:, ::-1]
    both = smooth(both, 0.03, 0.05, 0.06)
    hand = HAND.get(vid, {})
    if "side" in hand:
        both = drawn(sides[1], hand["side"], False)
    for s, v in sides.items():
        v.paint, v.drawn = paint, "side" in hand
        v.mask = both if s > 0 else both[:, ::-1]
        views["left" if s > 0 else "right"] = v
    ys, xs = np.nonzero(both)
    back = H * 0.55
    if len(xs):
        w = sides[1]
        c = np.unique(xs)[-int(0.5 / PX):-int(0.12 / PX)]
        back = w.v1 - np.median([ys[xs == q].max() for q in c]) * PX if len(c) else back
    belt = H * 0.6 if not len(xs) else sides[1].v1 - np.percentile([ys[xs == x].max() for x in np.unique(xs)], 50) * PX
    # the cabin's half width over its height
    A = np.concatenate([p.reshape(-1, 3) for p, _, _ in shell])
    A = A[np.abs(A[:, 2]) < L * 0.12]
    for name, s, (zb, za, yb, ya) in zip(("front", "rear"), (1, -1), screens(shell, L, tex, belt)):
        d = np.array([0, ya - yb, za - zb])
        ln = np.linalg.norm(d)
        d /= ln
        v = View([0, (ya + yb) / 2, (za + zb) / 2], [s, 0, 0], d, W / 2, -ln / 2 - 0.3, ln / 2 + 0.3, 0.45).look(shell, tex)
        y, x = np.mgrid[0:v.H, 0:v.W]
        t = (v.v1 - (y + 0.5) * PX) / ln + 0.5  # 0 at the foot, 1 at the roof
        yy = yb + t * (ya - yb)
        half = np.array([np.percentile(np.abs(A[np.abs(A[:, 1] - q) < H * 0.05, 0]), 90) if (np.abs(A[:, 1] - q) < H * 0.05).any() else 0.4 for q in np.linspace(H * 0.5, H, 12)])
        hw = np.interp(yy, np.linspace(H * 0.5, H, 12), half)
        u = np.abs((x + 0.5) * PX - v.hu)
        inner = (t > 0.15) & (t < 0.8) & (u < hw * 0.55)
        inner &= ~is_paint(v.im, paint) | ((t > 0.35) & (t < 0.7) if paint.max() < 0.35 else False)
        c = np.nanmedian(v.im[inner], 0)
        inner &= np.linalg.norm(np.nan_to_num(v.im, nan=9.0) - c, axis=2) < 0.2
        maybe = (t * ln > -(0.12 if s > 0 else 0.07)) & (t * ln < ln + 0.12) & (u < hw + 0.02)
        M = grown(v.im, inner, maybe, paint)
        if s < 0:
            M &= yy > back - 0.05
        M = M | M[:, ::-1]
        v.mask = even_top(smooth(M, 0.06, 0.09, 0.9))
        v.seed, v.may = inner, maybe
        if name in hand:
            v.mask = drawn(v, hand[name], True)
        views[name] = v
    # the windscreen's foot: one even curve above the wipers
    v = views["front"]
    c = np.nonzero(v.mask.any(0))[0]
    if len(c) > 40:
        low = v.H - 1 - v.mask[::-1][:, c].argmax(0).astype(float)
        i = slice(len(c) // 12, -(len(c) // 12))
        x = (c - v.W / 2) / v.W
        k = np.polyfit(x[i] ** 2, low[i], 1)
        if k[0] > 0:  # (a foot never arches up in the middle: a dark bonnet or dash took a bite)
            k = np.array([0, np.percentile(low[i], 85)])
        e = low[i] - np.polyval(k, x[i] ** 2)
        v.low = np.polyval(k, ((np.arange(v.W) - v.W / 2) / v.W) ** 2) + np.percentile(e, 12)
        v.mask &= np.arange(v.H)[:, None] < v.low
    pillars(views)
    return views, paint


def bus_windows(pp, tex, size):
    """The same for a bus: four upright sides; its panes are what is dark and colourless there, between the heights the guessed glass has."""
    W, H, L = size
    shell = [(m["P"], m["N"], m["UV"]) for m in pp.values()]
    G, N = (np.concatenate([m[k].mean(1) for q, m in pp.items() if q.endswith("glass")]) for k in ("P", "N"))
    A = np.concatenate([p.reshape(-1, 3) for p, _, _ in shell])
    half = np.percentile(np.abs(A[np.abs(A[:, 2]) < L * 0.12, 0]), 95)  # the body's own half width and ends, without its mirrors
    ends = np.percentile(A[(np.abs(A[:, 0]) < half * 0.5) & (A[:, 1] > H * 0.5) & (A[:, 1] < H * 0.8), 2], (0.5, 99.5))
    views = {}
    for name, u, hu in (("front", [1, 0, 0], W / 2), ("rear", [-1, 0, 0], W / 2), ("left", [0, 0, -1], L / 2), ("right", [0, 0, 1], L / 2)):
        v = View([0, 0, 0], u, [0, 1, 0], hu, H * 0.25, H + 0.02, 0.45)
        v.dep = None
        q = (N @ v.n > 0.5) & (G @ v.n > (L if name in ("front", "rear") else W) * 0.3)
        v.look(shell, tex)
        v.paint, v.drawn, v.mask = None, True, np.zeros((v.H, v.W), bool)
        v.seed = v.may = v.mask
        if q.sum() > 50:
            lo, hi = np.percentile(G[q, 1], (2, 99.5)) + [-0.04, 0.05]
            yy = v.v1 - (np.arange(v.H)[:, None] + 0.5) * PX
            im = nd.median_filter(np.nan_to_num(v.im, nan=1.0), (5, 5, 1))
            v.may = np.repeat((yy > lo) & (yy < hi), v.W, 1)
            x = (np.arange(v.W) + 0.5) * PX - v.hu
            v.may &= (np.abs(x) < half) if name in ("front", "rear") else (x * v.u[2] > ends[0]) & (x * v.u[2] < ends[1] - 0.05) & (v.dep < half + 0.05)
            v.seed = (im.max(2) < 0.44) & (np.ptp(im, 2) < 0.09) & v.may
            v.mask = smooth(v.seed, 0.05, 0.07, 0.05)
        views[name] = v
    f = views["front"]
    f.mask = smooth(f.mask | f.mask[:, ::-1], 0.08, 0.12, 0.5)
    pillars(views)
    for v in views.values():
        v.mask = nd.binary_fill_holes(v.mask)
    return views


def pillars(views, wide=0.05):
    """Windscreen and door glass never touch: each gives way where the other is nearer than `wide` (a dark pillar was read as glass)."""
    def at(v):
        y, x = np.nonzero(v.mask & np.isfinite(v.dep))
        return y, x, v.c + v.u * ((x + 0.5) * PX - v.hu)[:, None] + v.v * (v.v1 - (y + 0.5) * PX)[:, None] + v.n * v.dep[y, x][:, None]
    f = views["front"]
    fy, fx, F = at(f)
    for v in (views["left"], views["right"]):
        y, x, P = at(v)
        if not len(P) or not len(F):
            continue
        for w, wy, wx, d in ((v, y, x, cKDTree(F).query(P)[0]), (f, fy, fx, cKDTree(P).query(F)[0])):
            gone = np.zeros_like(w.mask)
            gone[wy[d < wide], wx[d < wide]] = True
            if gone.sum() * PX * PX > 0.002:
                w.mask = nd.binary_opening(w.mask & ~nd.binary_closing(gone, disk(0.03).astype(bool)), disk(0.03).astype(bool))


def sheet(views):
    """The views side by side: as they are, and with the outline."""
    r = []
    for v in views.values():
        a = np.nan_to_num(v.im, nan=1.0)
        b = a.copy()
        b[v.mask] = b[v.mask] * 0.6 + np.array([0, 0.4, 0])
        b[v.mask ^ nd.binary_erosion(v.mask)] = [1, 0, 1]
        b[v.seed ^ nd.binary_erosion(v.seed)] = [1, 1, 0]
        b[v.may ^ nd.binary_erosion(v.may)] = [0, 0.6, 1]
        r.append(np.concatenate([a, b]))
    h = max(x.shape[0] for x in r)
    return np.concatenate([np.pad(x, ((0, h - len(x)), (0, 6), (0, 0))) for x in (r[2], r[3], r[0])], 1)


def fit(v, m):
    """Glass corners onto the pane's smooth surface, softly from its edge, with its normals."""
    P = m["P"].reshape(-1, 3)
    x, y, d = v.at(P)
    q = [y - 0.5, x - 0.5]
    at = lambda a: nd.map_coordinates(a, q, order=1, mode="nearest")  # noqa: E731
    w = at(v.hold)
    to = at(v.pane)
    w = np.where(np.abs(to - d) < 0.12, w, 0)
    gy, gx = np.gradient(v.pane, PX)
    n = v.n - v.u * at(gx)[:, None] + v.v * at(gy)[:, None]
    m["P"] = (P + ((to - d) * w)[:, None] * v.n).reshape(-1, 3, 3)
    k = np.maximum(w, 0.6 * (at(v.phi) > -1e-3))[:, None]
    m["N"] = (m["N"].reshape(-1, 3) * (1 - k) + n / np.linalg.norm(n, axis=1)[:, None] * k).reshape(-1, 3, 3)


def split(m, f):
    """The triangles of m cut where f (one value per corner) is 0 -> (inside, outside)."""
    keys = ("P", "N", "C", "UV")
    A = np.concatenate([m[k] for k in keys], 2)
    up = f > 0
    n = up.sum(1)
    parts_ = {True: [A[n == 3]], False: [A[n == 0]]}
    for c, lone in ((1, True), (2, False)):
        q = n == c
        if not q.any():
            continue
        a, g = A[q], f[q]
        i = np.argmax(up[q] == lone, 1)
        r = np.arange(len(a))
        p0, p1, p2 = (a[r, (i + k) % 3] for k in range(3))
        g0, g1, g2 = (g[r, (i + k) % 3] for k in range(3))
        x1 = p0 + (p1 - p0) * (g0 / (g0 - g1))[:, None]
        x2 = p0 + (p2 - p0) * (g0 / (g0 - g2))[:, None]
        parts_[lone].append(np.stack([p0, x1, x2], 1))
        parts_[not lone] += [np.stack([x1, p1, p2], 1), np.stack([x1, p2, x2], 1)]
    out = []
    for s in (True, False):
        a = np.concatenate(parts_[s])
        a = a[np.linalg.norm(np.cross(a[:, 1, :3] - a[:, 0, :3], a[:, 2, :3] - a[:, 0, :3]), axis=1) > 1e-8]
        out.append(dict(zip(keys, np.split(a, [3, 6, 10], 2))))
    return out


def joined(a, b):
    return {**a, **{k: np.concatenate([a[k], b[k]]) for k in ("P", "N", "C", "UV")}}


def finer(m, views, size=0.04):
    """Big triangles that an outline may cross in four, until none is longer than `size`."""
    for _ in range(5):
        P = m["P"]
        ln = np.max([np.linalg.norm(P[:, a] - P[:, b], axis=1) for a, b in ((0, 1), (1, 2), (2, 0))], 0)
        q = ln > size
        if not q.any():
            break
        near = np.zeros(len(P), bool)
        for v in views.values():
            X = np.concatenate([P[q], (P[q] + P[q][:, [1, 2, 0]]) / 2], 1)  # (corners and edge middles)
            x, y, d = v.at(X.reshape(-1, 3))
            at = [y - 0.5, x - 0.5]
            f, z = (nd.map_coordinates(a, at, order=1, mode="nearest").reshape(-1, 6) for a in (v.phi, v.near))
            near[q] |= ((f > 0).any(1) & (f < 0).any(1) | (np.abs(f) < 0.012).any(1)) & (np.abs(d.reshape(-1, 6) - z).min(1) < 0.09) & (m["N"][q].mean(1) @ v.n > 0)
        if not near.any():
            break
        out = {}
        for k in ("P", "N", "C", "UV"):
            a, b, c = (m[k][near][:, i] for i in range(3))
            d, e, g = (a + b) / 2, (b + c) / 2, (c + a) / 2
            out[k] = np.concatenate([m[k][~near], *(np.stack(t, 1) for t in ((a, d, g), (d, b, e), (g, e, c), (d, e, g)))])
        m = {**m, **out}
    return m


def cut(pp, views, size=0.04):
    """Every triangle to the glass or to the body, cut along the outlines."""
    ink = pp["glass"]["C"][0, 0] if "glass" in pp else np.array([0.04, 0.05, 0.08, 0.4])
    new = {k: None for k in pp}
    for k, m in pp.items():
        m = finer(m, views, size)
        solid = "body" if k == "glass" else k.replace("_glass", "_pbr")
        pane = "glass" if k == "body" or k.replace("_pbr", "_glass") not in pp else k.replace("_pbr", "_glass")
        n = m["N"].mean(1)
        n = n / np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
        names = list(views)
        score = np.stack([np.maximum(n @ views[v].n + 0.3, 0) * np.stack([views[v].value(m["P"][:, c]) for c in range(3)]).max(0) for v in names])
        best = np.where(score.max(0) > 0, score.argmax(0), -1)
        gone = np.zeros(len(n), bool)  # (a second layer behind a pane shows as shreds)
        for v in views.values():
            gone |= (n @ v.n < -0.3) & (np.stack([v.value(m["P"][:, c]) for c in range(3)]).min(0) > 0.0)
        for b in range(-1, len(names)):
            q = (best == b) & ~gone
            if not q.any():
                continue
            t = {x: m[x][q] for x in ("P", "N", "C", "UV")}
            if b < 0:
                got = [(solid, t)]
            else:
                v = views[names[b]]
                x, y, _ = v.at(t["P"].reshape(-1, 3))
                f = nd.map_coordinates(v.phi, [y - 0.5, x - 0.5], order=1, mode="nearest").reshape(-1, 3)
                got = list(zip((pane, solid), split(t, f)))
                fit(v, got[0][1])
            for to, t in got:
                t["C"] = np.broadcast_to(ink if to.endswith("glass") else np.array([1.0, 1, 1, 0]), t["C"].shape)
                new[to] = {**pp[to], **t} if new[to] is None else joined(new[to], t)
    return {k: v for k, v in new.items() if v is not None}


def posts(v, pp, s):
    """Where (in columns of the side view) the post between front and rear door stands: the darkest strip near the seam."""
    out = []
    for a in (("door_fl", "door_rl") if s > 0 else ("door_fr", "door_rr"),):
        if any(x + "_pbr" not in pp for x in a):
            continue
        z = [np.percentile(pp[x + "_pbr"]["P"][..., 2], q) for x, q in zip(a, (1, 99))]
        c = v.at(np.array([[0, 0, np.mean(z)]]))[0][0]
        g = np.where(v.mask, v.im.sum(2), np.nan)
        r = int(0.14 / PX)
        c0 = int(c)
        if c0 - r < 0 or c0 + r >= v.W:
            continue
        col = np.nanmedian(np.where(np.isnan(g), 9, g)[:, c0 - r:c0 + r + 1][v.mask[:, c0]], 0) if v.mask[:, c0].any() else None
        if col is None:
            continue
        col = nd.uniform_filter1d(col, int(0.08 / PX))
        i = int(np.argmin(col + 0.15 * np.abs(np.arange(-r, r + 1)) / r))
        out.append(c0 - r + i if col[i] < np.median(col) - 0.03 else c)
    return out


def foot(pp, v, paint):
    """The black strip under the windscreen (wipers half read, specks of paint) becomes one plain black shape."""
    if paint.max() < 0.35:
        return
    y = np.arange(v.H)[:, None]
    low = np.where(v.mask.any(0), v.H - 1 - v.mask[::-1].argmax(0), 0)
    own = is_paint(v.im, paint) | np.isnan(v.im[..., 0])
    cols = np.nonzero(low)[0]
    strip = np.zeros_like(v.mask)
    if not len(cols):
        return
    dark = ~own & (y > low - 3) & (y < low + int(0.2 / PX)) & (low > 0)
    deep = nd.median_filter(np.array([np.nonzero(dark[:, c])[0].max() if dark[:, c].any() else low[c] for c in cols]), 25)
    deep = np.minimum(deep, low[cols] + np.median(deep - low[cols]) + 0.02 / PX)  # (not into a shaded bonnet)
    strip[:, cols] = (y > low[cols] - 0.1 / PX) & (y < nd.gaussian_filter1d(deep.astype(float), 6))
    f = np.minimum(nd.gaussian_filter(signed(strip), 2), 0.03)
    for k in [k for k in pp if not k.endswith("glass")]:
        m = pp[k]
        x, y, d = v.at(m["P"].reshape(-1, 3))
        q = [y - 0.5, x - 0.5]
        g, h = (nd.map_coordinates(a, q, order=1, mode="nearest").reshape(-1, 3) for a in (f, np.where(np.isfinite(v.dep), v.dep, -9)))
        on = (g.max(1) > 0) & (np.abs(d.reshape(-1, 3) - h).min(1) < 0.06) & (m["N"].mean(1) @ v.n > 0)
        t, o = split({c: m[c][on] for c in ("P", "N", "C", "UV")}, g[on])
        t["C"] = np.broadcast_to(black_on(paint), t["C"].shape)
        fit(v, t)
        for c in t:
            m[c] = np.concatenate([m[c][~on], t[c], o[c]])


# --- the mirrors --------------------------------------------------------------------------------------------------------
def tube(rings, close0, close1):
    """Rings (k, m, 3) of points skinned -> corners and smooth normals."""
    k, m = rings.shape[:2]
    a = np.arange(m)
    b = (a + 1) % m
    T = []
    for i in range(k - 1):
        T += [np.stack([i * m + a, i * m + b, (i + 1) * m + b], 1), np.stack([i * m + a, (i + 1) * m + b, (i + 1) * m + a], 1)]
    V = rings.reshape(-1, 3)
    for on, i in ((close0, 0), (close1, k - 1)):
        if on:
            V = np.concatenate([V, rings[i].mean(0)[None]])
            T.append(np.stack([np.full(m, len(V) - 1), i * m + b, i * m + a][::1 if i == 0 else -1], 1))
    T = np.concatenate(T)
    P = V[T]
    fn = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
    if (fn * (P.mean(1) - V.mean(0))).sum() < 0:
        P, T, fn = P[:, ::-1], T[:, ::-1], -fn
    N = np.zeros_like(V)
    np.add.at(N, T.ravel(), np.repeat(fn, 3, 0))
    N = N / np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]
    return P, N[T]


def mirror_box(v, at=None):
    """The lump that stands out of the side at the front window's lower corner -> (region, skin, box) or None."""
    d = np.where(v.deep > 0.2, v.deep, 0)
    skin = nd.grey_opening(nd.grey_closing(d, size=(9, 9)), footprint=disk(0.16).astype(bool))
    skin = nd.gaussian_filter(skin, 4)
    ys, xs = np.nonzero(v.mask)
    if not len(xs) or (not at and np.ptp(xs) * PX < 0.95):  # (a lorry's cab: its mirrors stand on arms, they stay)
        return None
    s = -v.u[2]  # (+1: the left side, the car's nose to the left)
    front = xs.min() if s > 0 else xs.max()
    y, x = np.mgrid[0:v.H, 0:v.W]
    ahead = (x - front) * s * PX  # m behind the window's front corner
    foot = ys[np.abs(xs - front) < 0.25 / PX].max()
    near = (ahead > -0.35) & (ahead < 0.95) & ((foot - y) * PX > -0.2) & ((foot - y) * PX < 0.35)
    if at:  # (told by hand: z, y)
        near = np.hypot((v.hu - x * PX) * s - at[0], v.v1 - y * PX - at[1]) < 0.22
    B = near & (d - skin > 0.035) & (skin > 0.3)
    lab, n = nd.label(nd.binary_closing(B, iterations=3))
    if not n:
        return None
    big = 1 + int(np.argmax(nd.sum(B * (d - skin), lab, range(1, n + 1))))
    B = lab == big
    if B.sum() * PX * PX < 0.006 or np.percentile((d - skin)[B], 95) < 0.07:
        return None
    return B, skin, d


def lumps(views, tex, shell, at=None):
    """Reads both mirrors, and mends the outline and the door's surface where they had hidden them."""
    got = {}
    for name, s in (("left", 1), ("right", -1)):
        v = views[name]
        w = View(v.c, v.u, v.v, v.hu, v.v0, v.v1, -2).look(shell, tex)
        v.deep = w.dep
        r = mirror_box(v, at)
        if not r:
            continue
        B, skin, d = r
        ys, xs = np.nonzero(B)
        out, z, yy = d[B], (v.hu - xs * PX) * s, v.v1 - ys * PX
        wide = out > np.median(skin[B]) + 0.05
        wide = wide if wide.sum() > 20 else np.ones(len(out), bool)
        size = (np.percentile(out, 98), np.percentile(yy[wide], [4, 96]), np.percentile(z[wide], [4, 96]))
        # the area the lump covers, with a smooth outline, and the door's surface carried on across it
        ys, xs = np.nonzero(nd.binary_dilation(B, iterations=6))
        hull = np.zeros(B.shape, np.uint8)
        cv2.fillConvexPoly(hull, cv2.convexHull(np.stack([xs, ys], 1).astype(np.int32)), 1)
        area = nd.gaussian_filter(signed(hull > 0), 2)
        d = nd.median_filter(np.where(v.deep > 0.2, v.deep, skin), 5)
        bad = (area > -0.01) | (np.abs(d - skin) > 0.05)
        full = cv2.inpaint(np.where(bad, 0, d).astype(np.float32), bad.astype(np.uint8), 5, cv2.INPAINT_NS)
        full = np.where(area > -0.02, nd.gaussian_filter(full, 4), d)
        # only where that surface is the car's flank: not round the corner onto windscreen or bonnet
        flank = signed(nd.binary_opening(full > np.median(skin[B]) - 0.1, iterations=3))
        area = np.minimum(area, nd.gaussian_filter(np.minimum(flank, 0.3), 2))
        # sill and upper edge of the front window as two lines that meet at its front corner; a black triangle before the glass
        cols = np.nonzero(v.mask.any(0))[0]
        cols = cols if s > 0 else cols[::-1]
        a = cols[int(0.28 / PX):int(0.75 / PX)]
        sill = np.polyfit(a, [np.nonzero(v.mask[:, c])[0].max() for c in a], 1)
        a = cols[int(0.3 / PX):int(0.55 / PX)]
        top = np.polyfit(a, [np.nonzero(v.mask[:, c])[0].min() for c in a], 1)
        y, x = np.mgrid[0:v.H, 0:v.W] + 0.5
        lines = np.minimum(sill[0] * x + sill[1] - y, y - top[0] * x - top[1]) * PX
        tip = (top[1] - sill[1]) / (sill[0] - top[0]) if abs(sill[0] - top[0]) > 1e-6 else cols[0]
        tip = float(np.clip(tip, cols[0] - (0.3 if s > 0 else 0.02) / PX, cols[0] + (0.02 if s > 0 else 0.3) / PX))
        back = (x - tip) * s * PX
        glass = np.where(area > 0, lines > 0, v.mask) & ((back > 0.1) | (v.mask & v.drawn))
        if glass.any():
            v.mask = nd.binary_opening(glass, disk(0.02).astype(bool))
        v.dep = np.where(area > -0.02, full, v.dep)
        # black before the glass, if what is round the lump there is black too: beside a painted pillar the patch is painted
        rim = (area < -0.01) & (area > -0.05) & (y < sill[0] * x + sill[1]) & ~v.mask & (back < 0.3) & np.isfinite(v.im[..., 0])
        lines = np.where(rim.any() and is_paint(v.im, paint_of(views))[rim].mean() > 0.6, -1.0, lines + SEAL)
        ring = (area < 0) & (area > -0.06) & (lines < -0.03) & (y > sill[0] * x + sill[1])
        shade = np.nanmedian(v.im[ring], 0) if ring.sum() > 50 else paint_of(views)
        got[s] = (area, full, lines, size, shade, is_paint(w.im[B][wide][None], paint_of(views))[0].mean())
    return got


def paint_of(views):
    return views["left"].paint


def mirrors(pp, views, tex, got, paint):
    """The lumps out, plain mirrors in. -> how many"""
    if not got:
        return 0
    mean = [np.mean([g[3][i] for g in got.values()], 0) for i in range(3)]
    for s, name in ((1, "left"), (-1, "right")):
        if s not in got:
            continue  # (one side only: old cars and some vans)
        v, (area, skin, lines, _, shade, own) = views[name], got[s]

        def look_up(a, P):
            x, y, d = v.at(P.reshape(-1, 3))
            return nd.map_coordinates(a, [y - 0.5, x - 0.5], order=1, mode="nearest").reshape(P.shape[:-1]), d.reshape(P.shape[:-1])

        for k in list(pp):
            m = pp[k]
            f, d = look_up(area, m["P"])
            q = (f.max(1) > 0) & (d.max(1) > look_up(skin, m["P"])[0].min(1) - 0.05)
            t = split({c: m[c][q] for c in ("P", "N", "C", "UV")}, f[q])[1]
            for c in t:
                m[c] = np.concatenate([m[c][~q], t[c]])
        x1, (y0, y1), (z0, z1) = mean
        root = float(np.median(skin[area > 0.02]))
        h = float(np.clip(y1 - y0, 0.11, 0.24))
        wd = float(np.clip(x1 - root - 0.05, 0.14, 0.25))
        dz = float(np.clip(z1 - z0, 0.09, 0.15))
        cy, cx, zb = (y0 + y1) / 2, min(x1 - wd / 2, root + 0.055 + wd / 2), (z0 + z1) / 2 - dz / 2
        t = np.linspace(0, 2 * np.pi, 24, endpoint=False)
        e = 2 / 3.4
        sx, sy = np.sign(np.cos(t)) * np.abs(np.cos(t)) ** e, np.sign(np.sin(t)) * np.abs(np.sin(t)) ** e
        rings = []
        for q in (0, 0.12, 0.35, 0.6, 0.8, 0.93, 1.0):
            k = max((1 - q ** 2.6) ** (1 / 2.2), 0.12) * (0.96 if q == 0 else 1)
            rings.append(np.stack([s * (cx - (1 - k) * wd * 0.12 + sx * wd / 2 * k), cy + sy * h / 2 * k * (1 - 0.1 * sx), np.full(24, zb + q * dz)], 1))
        shellP, shellN = tube(np.array(rings), False, True)
        face = np.array(rings[0]) * 1.0
        mid = face.mean(0)
        pane = mid + (face - mid) * 0.93 + [0, 0, 0.004]
        rimP, rimN = tube(np.stack([face, pane]), False, False)
        a, b = np.arange(24), (np.arange(24) + 1) % 24
        gp = np.stack([np.repeat(mid[None] + [0, 0, 0.004], 24, 0), pane[a], pane[b]], 1)
        gn = np.broadcast_to(np.array([0, 0, -1.0]), gp.shape)
        # the foot: from the door to the housing's inner lower corner
        ya, za = cy - h * 0.3, zb + dz * 0.55
        c, sn = np.cos(t[::2]), np.sin(t[::2])
        arm = [np.stack([np.full(12, s * x), yy + sn * ry, za + c * rz], 1) for x, yy, ry, rz in ((root - 0.05, ya - 0.015, 0.034, 0.06), (root + 0.01, ya - 0.012, 0.028, 0.05), (cx - wd * 0.25, ya + 0.01, 0.026, 0.04))]
        armP, armN = tube(np.array(arm), True, True)
        # the patch: glass where the window goes on, black in the little triangle before it, paint around
        st = 3
        yy, xx = np.nonzero((area > -0.03)[:-st:st, :-st:st])
        g = lambda i, k: v.c + v.u * ((k * st + 0.5) * PX - v.hu)[:, None] + v.v * (v.v1 - (i * st + 0.5) * PX)[:, None] + v.n * skin[i * st, k * st][:, None]  # noqa: E731
        q = [g(yy, xx), g(yy + 1, xx), g(yy + 1, xx + 1), g(yy, xx + 1)]
        P = np.concatenate([np.stack([q[0], q[1], q[2]], 1), np.stack([q[0], q[2], q[3]], 1)])
        gy, gx = np.gradient(skin, PX)
        x, y, _ = v.at(P.reshape(-1, 3))
        N = v.n - v.u * nd.map_coordinates(gx, [y, x], order=1)[:, None] + v.v * nd.map_coordinates(gy, [y, x], order=1)[:, None]
        plate = {"P": P, "N": (N / np.linalg.norm(N, axis=1)[:, None]).reshape(P.shape), "C": np.ones((*P.shape[:2], 4)), "UV": np.zeros((*P.shape[:2], 2))}
        plate = split(plate, look_up(area, P)[0])[0]
        pane, rest = split(plate, look_up(v.phi, plate["P"])[0])
        upper, lower = split(rest, look_up(lines, rest["P"])[0])
        home = "door_fl_pbr" if s > 0 else "door_fr_pbr"
        home = home if home in pp and pp[home]["P"][..., 2].max() > zb - 0.1 else "body"
        # a clean spot of paint on that door, and the lump's own colour: black mirrors stay black
        m = pp[home]
        uv, nn = m["UV"].mean(1), m["N"].mean(1)
        px = tex[np.clip((uv[:, 1] * tex.shape[0]).astype(int), 0, tex.shape[0] - 1), np.clip((uv[:, 0] * tex.shape[1]).astype(int), 0, tex.shape[1] - 1)]
        cost = np.linalg.norm(px - paint, axis=1) + 2 * (np.abs(nn @ v.n) < 0.8) + 0.3 * np.abs(m["P"].mean(1)[:, 1] - cy + 0.35)
        spot = uv[np.argmin(cost)]
        near = uv[np.argmin(cost - np.linalg.norm(px - paint, axis=1) + 3 * np.linalg.norm(px - shade, axis=1))]  # (as the door is lit there)
        black = own < 0.15 and paint.max() >= 0.35
        ink = black_on(tex[min(int(spot[1] * tex.shape[0]), tex.shape[0] - 1), min(int(spot[0] * tex.shape[1]), tex.shape[1] - 1)])
        plain = np.array([1.0, 1, 1, 0])
        for P, N, c, at in ((shellP, shellN, ink if black else plain, spot), (rimP, rimN, ink, spot), (gp, gn, ink * 3, spot), (armP, armN, ink, spot), (upper["P"], upper["N"], ink, spot), (lower["P"], lower["N"], plain, near)):
            pp[home] = joined(pp[home], {"P": P, "N": N, "C": np.broadcast_to(np.minimum(c, 1), (*P.shape[:2], 4)), "UV": np.broadcast_to(at, (*P.shape[:2], 2))})
        to = home.replace("_pbr", "_glass")
        to = to if to in pp else "glass"
        if to in pp and len(pane["P"]):
            pane["C"] = np.broadcast_to(pp[to]["C"][0, 0], pane["C"].shape)
            pp[to] = joined(pp[to], pane)
    return len(got)


def clean(src, dst, size):
    """One car file made anew. -> its manifest numbers and what was found"""
    j, B = load(src)
    if j.get("asset", {}).get("extras", {}).get("windows"):
        raise ValueError("cleaned already: give the folder with the files as built (--src)")
    pp, tex = parts(j, B), picture(j, B)
    shell = [(m["P"], m["N"], m["UV"]) for m in pp.values()]
    if src.name.startswith("veh-bus_"):
        views = bus_windows(pp, tex, size)
        for v in views.values():
            v.ready()
        pp = cut(pp, views, 0.16)  # (long straight edges)
        j.setdefault("asset", {}).setdefault("extras", {})["windows"] = 1
        return save(j, B, pp, dst), {"m2": {k: round(float((v.phi > 0).sum() * PX * PX), 2) for k, v in views.items()}}
    views, paint = windows(pp, tex, size, src.name[4:].split(".")[0])
    at = HAND.get(src.name[4:].split(".")[0], {}).get("mirrors", True)  # (false: they stay; [z, y]: where they are)
    got = lumps(views, tex, shell, at if isinstance(at, list) else None) if at else {}
    for k, v in views.items():
        v.ready(posts(v, pp, 1 if k == "left" else -1) if k in ("left", "right") and not v.drawn else ())
    pp = cut(pp, views)
    foot(pp, views["front"], paint)
    n = mirrors(pp, views, tex, got, paint)
    j.setdefault("asset", {}).setdefault("extras", {})["windows"] = 1
    r = save(j, B, pp, dst)
    return r, {"mirrors": n, "m2": {k: round(float((v.phi > 0).sum() * PX * PX), 2) for k, v in views.items()}}


def _one(job):
    i, src, dst, size = job
    try:
        return i, clean(src, dst, size), ""
    except Exception as e:  # noqa: BLE001  (one odd car must not stop the other 256: it stays as it was, and is named)
        return i, None, f"{type(e).__name__}: {e}"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("ids", nargs="*", help="without ids: every car")
    ap.add_argument("--src", default=str(DIR), help="folder with the files as they were built (a second pass needs them)")
    ap.add_argument("--out", help="write there, leave the game's files alone")
    ap.add_argument("--write", action="store_true", help="write the game's files and their sizes in manifest.json")
    ap.add_argument("--sheet", help="only a picture of what was read")
    ap.add_argument("-j", type=int, default=4)
    a = ap.parse_args()
    mp = DIR / "manifest.json"
    whole = json.loads(mp.read_text())
    man = whole["vehicles"]
    ids = a.ids or [i for i, v in man.items() if v["category"] == "car" and v.get("pbr")]
    if a.sheet:
        rows = []
        for i in ids:
            j, B = load(Path(a.src) / man[i]["file"])
            q = parts(j, B), picture(j, B), man[i]["actual_size"]
            rows.append(sheet(bus_windows(*q) if i.startswith("bus_") else windows(*q, i)[0]))
        w = max(r.shape[1] for r in rows)
        Image.fromarray((np.concatenate([np.pad(r, ((0, 8), (0, w - r.shape[1]), (0, 0))) for r in rows]) * 255).astype(np.uint8)).save(a.sheet, quality=88)
        return
    if bool(a.out) == a.write:
        ap.error("either --out DIR or --write")
    out = DIR if a.write else Path(a.out)
    out.mkdir(exist_ok=True)
    bad = 0
    with Pool(a.j) as pool:
        for i, r, err in pool.imap_unordered(_one, [(i, Path(a.src) / man[i]["file"], out / man[i]["file"], man[i]["actual_size"]) for i in ids]):
            print(i, err or r, flush=True)
            bad += not r
            if r:
                man[i].update(r[0], fit=r[0]["bytes"])  # (its lamps and plates stay where they were measured)
    if a.write:
        mp.write_text(json.dumps(whole, ensure_ascii=False, indent=1))
    raise SystemExit(bad > 0)


if __name__ == "__main__":
    main()
