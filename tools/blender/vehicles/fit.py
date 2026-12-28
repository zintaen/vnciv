"""Where the parts put on a finished vehicle really belong: read from the body that ships, not from the builder's old one."""
from __future__ import annotations

import gzip
import io
import json
import re
import struct
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT), str(ROOT / "tools/blender")]
from pipeline import edits as E  # noqa: E402
from vehicles.catalog import BY_ID  # noqa: E402

_DT = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
_NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def _acc(j, B, i):
    a = j["accessors"][i]
    v = j["bufferViews"][a["bufferView"]]
    d, c = np.dtype(_DT[a["componentType"]]), _NC[a["type"]]
    r = np.ndarray((a["count"], c), d, B, v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride", d.itemsize * c), d.itemsize)).astype(np.float64)
    return r / np.iinfo(d).max if a.get("normalized") else r


def _local(n):
    if "matrix" in n:
        return np.array(n["matrix"], float).reshape(4, 4).T
    x, y, z, w = n.get("rotation", [0, 0, 0, 1])
    M = np.eye(4)
    M[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(n.get("scale", [1, 1, 1]))
    M[:3, 3] = n.get("translation", [0, 0, 0])
    return M


class Model:
    """A shipped `veh-<id>.glb.gz`: parts [(name, tri (n,3,3) in vehicle metres, colour (n,3,3) or None, uv (n,3,2) or None)], node matrices, base texture."""

    def __init__(self, path):
        with open(path, "rb") as f:
            b = gzip.decompress(f.read())
        ln = struct.unpack("<I", b[12:16])[0]
        j, B = json.loads(b[20 : 20 + ln]), b[20 + ln + 8 :]
        self.json, self.world, self.parts, self.lens, self.img, self.seen = j, {}, [], [], None, {}
        N = j["nodes"]

        def walk(i, P):
            self.world[i] = P @ _local(N[i])
            for c in N[i].get("children", []):
                walk(c, self.world[i])

        for i in j["scenes"][0]["nodes"]:
            walk(i, np.eye(4))
        self.node = {N[i].get("name", ""): M for i, M in self.world.items()}
        for i, M in self.world.items():
            if "mesh" not in N[i]:
                continue
            for p in j["meshes"][N[i]["mesh"]]["primitives"]:
                at = p["attributes"]
                v = _acc(j, B, at["POSITION"]) @ M[:3, :3].T + M[:3, 3]
                ix = _acc(j, B, p["indices"])[:, 0].astype(int) if "indices" in p else np.arange(len(v))
                col = _acc(j, B, at["COLOR_0"])[:, :3][ix].reshape(-1, 3, 3) if "COLOR_0" in at else None
                uv = _acc(j, B, at["TEXCOORD_0"])[ix].reshape(-1, 3, 2) if "TEXCOORD_0" in at and p.get("material") is not None else None
                self.parts.append((N[i].get("name", ""), v[ix].reshape(-1, 3, 3), col, uv))
                lamp = at.get("_LAMP")
                if lamp is not None:  # (a lens the builder made: 0.25 low, 0.5 high beam, more = tail)
                    self.lens.append((N[i].get("name", ""), v, np.round(_acc(j, B, lamp)[:, 0] * 4).astype(int)))
        mats = j.get("materials") or []
        t = (mats[0].get("pbrMetallicRoughness", {}).get("baseColorTexture") if mats else None)
        if t:
            from PIL import Image

            bv = j["bufferViews"][j["images"][j["textures"][t["index"]].get("source", j["textures"][t["index"]].get("extensions", {}).get("EXT_texture_webp", {}).get("source"))]["bufferView"]]
            o = bv.get("byteOffset", 0)
            self.img = np.asarray(Image.open(io.BytesIO(B[o : o + bv["byteLength"]])).convert("RGB"), np.float32) / 255


    def tail_gap(self, y, z):
        """Metres from (y, z) on the mirror line to the nearest body vertex or triangle middle within 8 cm of that line."""
        t = np.concatenate([t for n, t, _, _ in self.parts if not re.search(r"_wheel|_kickstand|_steer|_crank|_pedal", n)])
        p = np.concatenate([t.reshape(-1, 3), t.mean(1)])
        p = p[np.abs(p[:, 0]) < 0.08]
        return float(np.hypot(p[:, 1] - y, p[:, 2] - z).min())


def view(m, *a, **k):
    """_view(), once per model and view."""
    key = (a, tuple(k.items()))
    if key not in m.seen:
        m.seen[key] = _view(m, *a, **k)
    return m.seen[key]


def _view(m, side, x0, x1, y0, y1, step=0.004, skip=r"_interior$|_steering", depth=1.2, colour=True):
    """The body seen straight on from the front ("F"), the rear ("R") or from above ("T", rows = z): grids [row = y up,
    col = x] of out (metres along the outward axis, NaN = nothing), colour and part number. Splatted points, a third of a
    cell apart at most."""
    s = -1 if side == "R" else 1
    if side == "T":
        import copy

        m = copy.copy(m)
        m.parts = [(n, t[:, :, [0, 2, 1]], c, u) for n, t, c, u in m.parts]
    H, W = int(round((y1 - y0) / step)), int(round((x1 - x0) / step))
    far = max((s * t[:, :, 2]).max() for n, t, _, _ in m.parts if len(t))
    Z, C, I = np.full(H * W, -np.inf), np.zeros((H * W, 3), np.float32), np.full(H * W, -1)
    for pi, (name, t, col, uv) in enumerate(m.parts):
        if re.search(skip, name):
            continue
        lo, hi = t.min(1), t.max(1)
        k = (hi[:, 0] > x0) & (lo[:, 0] < x1) & (hi[:, 1] > y0) & (lo[:, 1] < y1) & ((s * t[:, :, 2]).max(1) > far - depth)
        t = t[k]
        if not len(t):
            continue
        c, u = col[k] if col is not None else None, uv[k] if uv is not None else None
        n = np.maximum(1, np.ceil(np.maximum((hi - lo)[k][:, 0], (hi - lo)[k][:, 1]) / step * 1.8).astype(int))
        for q in np.unique(n):
            a, b = np.meshgrid(np.arange(q + 1), np.arange(q + 1), indexing="ij")
            g = a + b <= q
            w = np.stack([a[g], b[g], q - a[g] - b[g]], 1) / q
            sel = np.nonzero(n == q)[0]
            for part in np.array_split(sel, max(1, len(sel) * len(w) // 2_000_000 + 1)):
                p = np.einsum("wk,nkd->nwd", w, t[part]).reshape(-1, 3)
                ci, ri = np.floor((p[:, 0] - x0) / step).astype(int), np.floor((p[:, 1] - y0) / step).astype(int)
                ok = (ci >= 0) & (ci < W) & (ri >= 0) & (ri < H)
                cell, z = (ri * W + ci)[ok], s * p[ok, 2]
                o = np.argsort(z, kind="stable")
                cell, z, src = cell[o], z[o], np.nonzero(ok)[0][o]
                cell, last = np.unique(cell[::-1], return_index=True)
                z, src = z[::-1][last], src[::-1][last]
                better = z > Z[cell]
                cell, z, src = cell[better], z[better], src[better]
                Z[cell], I[cell] = z, pi
                if colour:
                    ti, wi = part[src // len(w)], w[src % len(w)]
                    v = np.ones((len(src), 3), np.float32) if c is None else np.einsum("nk,nkd->nd", wi, c[ti])
                    if u is not None and m.img is not None:
                        q2 = np.einsum("nk,nkd->nd", wi, u[ti]) % 1.0
                        v = v * m.img[np.minimum((q2[:, 1] * m.img.shape[0]).astype(int), m.img.shape[0] - 1), np.minimum((q2[:, 0] * m.img.shape[1]).astype(int), m.img.shape[1] - 1)]
                    elif c is not None:
                        v = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.maximum(v, 1e-6) ** (1 / 2.4) - 0.055)
                    C[cell] = v
    Z[np.isinf(Z)] = np.nan
    return Z.reshape(H, W), C.reshape(H, W, 3), I.reshape(H, W)


LONG, SHORT, MOTO = (0.52, 0.11), (0.33, 0.165), (0.19, 0.14)  # number plates, m (QCVN 08:2024/BCA)


def _fill(a):
    """NaN → the nearest value along the row, then along the column."""
    for ax in (1, 0):
        b = np.moveaxis(a, ax, 1)
        for flip in (False, True):
            b = b[:, ::-1] if flip else b
            ix = np.where(np.isnan(b), 0, np.arange(b.shape[1]))
            np.maximum.accumulate(ix, axis=1, out=ix)
            b = b[np.arange(b.shape[0])[:, None], ix]
            b = b[:, ::-1] if flip else b
        a = np.moveaxis(b, 1, ax)
    return np.nan_to_num(a)


def seat(Z, x0, y0, step, cx, cy, w, h, slope=None):
    """A w x h board pressed on the body at (cx, cy): dict(z = its back face's outward position at the centre, slope = dz/dy,
    gap = the widest space behind it, mean = the mean one, cover = the share with body behind it) or None."""
    c0, c1 = int(round((cx - w / 2 - x0) / step)), int(round((cx + w / 2 - x0) / step))
    r0, r1 = int(round((cy - h / 2 - y0) / step)), int(round((cy + h / 2 - y0) / step))
    if r0 < 0 or c0 < 0 or r1 > Z.shape[0] or c1 > Z.shape[1]:
        return None
    P = Z[r0:r1, c0:c1]
    ok = ~np.isnan(P)
    if ok.mean() < 0.6:
        return None
    yy = (np.arange(r0, r1) + 0.5) * step + y0 - cy
    # the board rests on what stands out furthest across its width: the slope is that of the row maxima
    row = np.array([np.nanpercentile(p, 96) if k.mean() > 0.5 else np.nan for p, k in zip(P, ok)])
    k = ~np.isnan(row)
    if k.sum() < 4:
        return None
    b = np.median([(row[k][i] - row[k][j]) / (yy[k][i] - yy[k][j]) for i in range(0, k.sum(), 2) for j in range(0, i - 4, 3)] or [0.0])
    b = float(np.clip(b, -0.45, 0.45)) if slope is None else slope
    d = P - b * yy[:, None]
    z = float(np.nanpercentile(d, 99.5))
    g = z - d[ok]
    return dict(z=z, slope=b, gap=float(np.percentile(g, 97)), mean=float(g.mean()), cover=float(ok.mean()))


def _edges(Z, C):
    """How strongly each cell is a vertical (gx) or horizontal (gy) line in the paint or a step in the body, 0..1, mirrored."""
    Zf = _fill(Z)
    gx, gy = np.zeros(Z.shape), np.zeros(Z.shape)
    for A, k in ((C, 0.07), (Zf[:, :, None], 0.008)):
        for ch in range(A.shape[2]):
            a = A[:, :, ch]
            gx[:, 1:-1] = np.maximum(gx[:, 1:-1], np.minimum(np.abs(a[:, 2:] - a[:, :-2]) / k, 1))
            gy[1:-1] = np.maximum(gy[1:-1], np.minimum(np.abs(a[2:] - a[:-2]) / k, 1))
    gx, gy = (gx + gx[:, ::-1]) / 2, (gy + gy[:, ::-1]) / 2
    wide = lambda g, ax: np.maximum(g, np.maximum(np.roll(g, 1, ax), np.roll(g, -1, ax)))
    return wide(gx, 1), wide(gy, 0)


def panels(gx, gy, y0, step):
    """Per row (its middle): the rectangle on the mirror line that reads most like a place for a plate, an outline or a step
    on its four sides and little inside: arrays (score, w, h)."""
    H, W = gx.shape
    mid = W // 2
    I = np.pad(np.cumsum(np.cumsum(np.maximum(gx, gy), 0), 1), ((1, 0), (1, 0)))
    down, along = np.pad(np.cumsum(gx, 0), ((1, 0), (0, 0))), np.pad(np.cumsum(gy, 1), ((0, 0), (1, 0)))
    best = np.zeros((3, H)) + np.array([[-9.0], [0.0], [0.0]])
    m = 4
    for hw in range(int(0.12 / step), int(0.36 / step), 2):
        a, b = mid - hw, mid + hw
        line = (along[:, b - 3] - along[:, a + 3]) / (2 * hw - 6)
        for rh in range(int(0.09 / step), int(0.30 / step), 2):
            r = np.arange(2, H - 3 - rh)
            side = (down[r + rh - 2, a] - down[r + 2, a]) / (rh - 4)
            t, bo = line[r + rh], line[r]
            inner = (I[r + rh - m, b - m] - I[r + m, b - m] - I[r + rh - m, a + m] + I[r + m, a + m]) / ((rh - 2 * m) * (2 * hw - 2 * m))
            w, h = 2 * hw * step, rh * step
            size = min(abs(w - lw) / 0.2 + abs(h - lh) / 0.1 for lw, lh in ((0.52, 0.12), (0.34, 0.17)))
            s = 0.9 * side + 0.6 * t + 0.6 * bo + 0.9 * np.minimum(side, np.minimum(t, bo)) - 1.6 * inner - 0.35 * size
            c = r + rh // 2
            k = s > best[0, c]
            best[:, c[k]] = np.stack([s[k], np.full(k.sum(), w), np.full(k.sum(), h)])
    return best


def car_plate(Z, C, x0, y0, step, side, prior, ylo=0.22, yhi=1.25, only=None):
    """Where the plate of a four-wheeled vehicle goes: dict(y, w, h, score, panel, z, slope, gap, mean, cover)."""
    gx, gy = _edges(Z, C)
    sc, pw, ph = panels(gx, gy, y0, step)
    g = np.maximum(gx, gy)
    out = np.nanmax(np.where(np.abs((np.arange(Z.shape[1]) + 0.5) * step + x0) < 0.4, Z, np.nan))
    back = (lambda d: 6 * max(0.0, d - 0.06)) if side == "F" else (lambda d: 2.5 * max(0.0, d - 0.25))
    best = None
    for r in range(int((ylo - y0) / step), int((yhi - y0) / step), 2):
        y = (r + 0.5) * step + y0
        for (w, h), like in [(z, 0.0) for z in only or ()] or ((LONG, 0.5 if side == "F" else 0.0), (SHORT, 0.0 if side == "F" else 0.15)):
            q = seat(Z, x0, y0, step, 0.0, y, w, h)
            if not q or q["cover"] < 0.93:
                continue
            c0, c1, r0, r1 = (int(round(v / step)) for v in (-w / 2 - x0, w / 2 - x0, y - h / 2 - y0, y + h / 2 - y0))
            inner = g[r0 + 3 : r1 - 3, c0 + 3 : c1 - 3].mean()
            p = max(0.0, sc[r])
            over = min(1.0, p) * (max(0, w - pw[r] - 0.08) / 0.15 + max(0, h - ph[r] - 0.015) / 0.05)
            if side == "R":  # (a lip over it that stands out further: the recess of a boot lid, or of a bumper)
                lip = np.nanmedian(Z[r1 + 2 : r1 + int(0.10 / step), c0 + 10 : c1 - 10], axis=1)
                lip = np.nanmax(lip) if np.isfinite(lip).any() else -9
                like += 0.8 * float(np.clip((lip - q["z"] - 0.005) / 0.015, 0, 1))
            s = p + like - over - 1.5 * inner - max(0.0, q["gap"] - 0.015) / 0.025 - back(out - q["z"]) - 2 * max(0.0, abs(q["slope"]) - 0.25) - (1.5 if side == "F" else 0.9) * abs(y - prior)
            if best is None or s > best["score"]:
                best = dict(q, y=y, w=w, h=h, score=float(s), panel=(float(sc[r]), float(pw[r]), float(ph[r])))
    return best


def _runs(k, least):
    """(first, last) of each run of True of at least `least` cells."""
    e = np.flatnonzero(np.diff(np.concatenate([[0], np.asarray(k, int), [0]])))
    return [(a, b - 1) for a, b in zip(e[::2], e[1::2]) if b - a >= least]


def two_wheel_plate(m, spec, tilt=0.24, top=None):
    """A motorbike's plate hangs under its tail lamp, behind the tyre, leaning with the mudguard: dict(y, z, w, h, slope,
    arm = the strut from its back to the tail or None, lamp = (y, half height, z) of the tail lamp or None)."""
    w, h = MOTO
    step, x0, y0 = 0.003, -0.5, 0.05
    Z, C, I = view(m, "R", x0, -x0, y0, 1.35, step, skip=r"_interior$|_steering|_steer_mesh$|_wheel|_kickstand|_crank|_pedal|_glass$")
    W = Z.shape[1] // 2
    yy = (np.arange(Z.shape[0]) + 0.5) * step + y0
    near = slice(W - int(0.045 / step), W + int(0.045 / step))
    Zc, Cc = Z[:, near], C[:, near]
    tail = np.nanmax(np.where(yy[:, None] > 0.35, Zc, np.nan))
    prof = np.array([np.nanpercentile(r, 90) if (~np.isnan(r)).mean() > 0.25 else np.nan for r in Zc])  # how far back the tail reaches, by height
    red = (Cc[:, :, 0] > 0.28) & (Cc[:, :, 0] > 2.0 * Cc[:, :, 1]) & (Cc[:, :, 0] > 2.0 * Cc[:, :, 2]) & (Zc > tail - 0.30)
    lamps = [(a, b) for a, b in _runs((red.mean(1) > 0.45) & (yy > 0.40), 6)]
    under, hand = None, top
    if lamps:
        under = yy[lamps[0][0]] - 0.004
        big = max(lamps, key=lambda q: q[1] - q[0])
        lamp = (float(yy[big[0]] + yy[big[1]]) / 2, float(yy[big[1]] - yy[big[0]]) / 2, float(np.nanmedian(prof[big[0] : big[1] + 1])))
    else:
        k = np.flatnonzero((prof > tail - 0.05) & (yy > 0.35))
        under = yy[k[0]] - 0.004 if len(k) else 0.6
        f = np.where(np.isnan(prof), 0, _box((red & (Cc[:, :, 0] > 0.2)).astype(float), (8, 0)).mean(1) + 1e-6)
        i = int(np.argmax(f)) if f.max() > 0.12 else int(np.nanargmax(np.where(yy > under, prof, np.nan)))
        lamp = (float(yy[i]), 0.035, float(prof[i]))
    top = under if hand is None else hand
    c, s = np.cos(tilt), np.sin(tilt)
    y = top - h / 2 * c
    t = np.linspace(-h / 2, h / 2, 25)
    py, dz = y + t * c, -t * s  # (the lower edge further back)
    need = [-9.0]
    up = np.linspace(h / 2, h / 2 + (0.012 if lamps else 0.06), 9)  # (clear of what ends over it: the tip of the mudguard)
    for q, d in zip(np.concatenate([py, y + up * c]), np.concatenate([dz, -up * s])):
        i = int((q - y0) / step)
        if 0 <= i < len(prof) and not np.isnan(prof[i]):
            need.append(prof[i] + 0.004 - d)
    for wh in spec["wheels"]:
        p = m.node.get(f"{spec['id']}_{wh['node']}")
        if p is not None and abs(p[0, 3]) < 0.1 and p[2, 3] < 0:
            for q, d in zip(py, dz):
                r = wh["r"] + 0.03
                if abs(q - p[1, 3]) < r:
                    need.append(-p[2, 3] + np.sqrt(r * r - (q - p[1, 3]) ** 2) - d)
    z = max(need)
    if z < tail - 0.12:  # (nothing behind it but the lamp's housing over it: hang it from the tail)
        z = tail - 0.12
    # what it hangs from: the nearest of the body in front of it, no higher than its upper edge and a little
    q = np.concatenate([t.reshape(-1, 3) for n, t, _, _ in m.parts if re.search(r"_body$|_mudguard$", n)])
    q = q[np.abs(q[:, 0]) < 0.06]
    ay, az = y + 0.25 * h * c, z - 0.25 * h * s - 0.004
    q = q[(q[:, 1] < top + 0.05) & (q[:, 1] > y) & (-q[:, 2] < az - 0.01) & (-q[:, 2] > az - 0.45)]
    arm = None
    if len(q):
        d = np.hypot(q[:, 1] - ay, -q[:, 2] - az)
        i = int(np.argmin(d))
        k = 1 + 0.03 / max(d[i], 0.01)  # (into it by 3 cm)
        arm = [[float(ay), float(az)], [float(ay + (q[i, 1] - ay) * k), float(az + (-q[i, 2] - az) * k)]]
    if lamp[0] < y + h / 2 * c + 0.02:  # (none drawn, or it would shine behind the plate: at the plate's upper edge)
        i = int(np.clip((y + h / 2 * c + 0.03 - y0) / step, 0, len(prof) - 1))
        near = prof[max(0, i - 8) : i + 9]
        lamp = (float(yy[i]), 0.025, float(np.nanmax(near)) if (~np.isnan(near)).any() else z - 0.03)
    return dict(y=float(y), z=float(z), w=w, h=h, slope=-float(np.tan(tilt)), arm=arm, lamp=lamp, red=len(lamps))


def _box(a, r):
    """Mean over (2 r[0] + 1) x (2 r[1] + 1) cells."""
    for ax, k in enumerate(r):
        c = np.cumsum(np.pad(a, [(k + 1, k) if i == ax else (0, 0) for i in range(2)]), axis=ax)
        n = a.shape[ax]
        a = (np.take(c, np.arange(n) + 2 * k, ax) - np.take(c, np.maximum(np.arange(n) - 1, 0), ax)) / (2 * k + 1)
    return a


def car_lamps(Z, C, x0, y0, step, side, half, H):
    """One lamp of the mirrored pair as drawn in the paint, on the +x side: (x, y, w, h, z). The tail lamps are red, the
    headlamps the busiest patch beside the grille; both stand well out from the middle."""
    n = Z.shape[1] // 2
    xx, yy = (np.arange(n) + 0.5) * step, (np.arange(Z.shape[0]) + 0.5) * step + y0
    a, b = C[:, n:], C[:, :n][:, ::-1]
    c, z = np.where((np.abs(Z[:, n:] - Z[:, :n][:, ::-1]) < 0.05)[..., None], (a + b) / 2, a), Z[:, n:]
    on = ~np.isnan(z) & (xx[None] > 0.42 * half) & (xx[None] < 0.99 * half) & (yy[:, None] > 0.28 * H) & (yy[:, None] < 0.75 * H)
    if side == "R":
        body = np.median(c[~np.isnan(z) & (yy[:, None] > 0.35 * H) & (yy[:, None] < 0.6 * H) & (xx[None] < 0.6 * half)], axis=0)
        k = (c[..., 0] > 0.22) & (c[..., 0] > 1.7 * c[..., 1]) & (c[..., 0] > 1.7 * c[..., 2])
        if body[0] > 1.6 * max(body[1], body[2]):  # a red car: its lamps are darker or duller than its paint
            k = (c[..., 0] > 1.25 * c[..., 1:].max(2)) & (c[..., 0] > 0.18) & (np.abs(c - body).sum(2) > 0.25)
        s, r = (k & on).astype(float), (0.06, 0.09)
    else:
        L = c.mean(2)
        m = _box(L, (3, 3))
        s = np.minimum(np.sqrt(np.maximum(_box(L * L, (3, 3)) - m * m, 0)) / 0.10, 1) * on
        s *= np.clip(1.6 - (c.max(2) - c.min(2)) * 3, 0.2, 1)  # (glass and chrome, not paint)
        r = (0.07, 0.14)
    s = np.where(np.isnan(s), 0, s)
    f = _box(s, tuple(int(v / step) for v in r))
    f = f - 0.45 * np.abs(yy[:, None] - (0.50 if side == "F" else 0.58) * H) / H
    i, j = np.unravel_index(np.argmax(f), f.shape)
    win = (np.abs(yy[:, None] - yy[i]) < 1.5 * r[0]) & (np.abs(xx[None] - xx[j]) < 1.6 * r[1])
    w = s * win
    if w.sum() < 20:
        return None
    px, py = w.sum(0) / w.sum(), w.sum(1) / w.sum()
    q = lambda p, v, t: float(np.interp(t, np.cumsum(p), v))
    x, y, w_, h_ = q(px, xx, 0.5), q(py, yy, 0.5), q(px, xx, 0.92) - q(px, xx, 0.08), q(py, yy, 0.92) - q(py, yy, 0.08)
    g = z[max(0, i - 6) : i + 7, max(0, int(x / step) - 6) : int(x / step) + 7]
    g = z[max(0, int((y - y0) / step) - 6) : int((y - y0) / step) + 7, max(0, int(x / step) - 6) : int(x / step) + 7]
    return dict(x=x, y=y, w=w_, h=h_, z=float(np.nanmax(g)) if (~np.isnan(g)).any() else float(np.nanmax(z)), power=float(w.sum() * step * step))


def saddle(m, spec):
    """The seat anchors of a bicycle or motorbike on the saddle it has: {"seat": [x, y, z], "seat2"?}. The anchor is where the
    rider's trousers meet the saddle (the hips stand 9 cm over it)."""
    step, z0 = 0.005, -1.1
    a = spec["anchors"]
    top = view(m, "T", -0.045, 0.045, z0, 0.35, step, skip=r"_wheel|_steer|_kickstand|_crank|_pedal|_glass$", depth=9, colour=False)[0]
    prof = np.array([np.nanmedian(r) if (~np.isnan(r)).mean() > 0.4 else np.nan for r in top])
    zz = (np.arange(len(prof)) + 0.5) * step + z0
    at = lambda z: float(np.nanmedian(prof[np.abs(zz - z) < 0.03])) if (np.abs(zz - z) < 0.03).any() else np.nan
    x, y, z = a["seat"]
    out = {}
    if spec["category"] == "bicycle":
        k = (zz < -0.10) & (zz > -0.65)
        hi = np.nanpercentile(prof[k], 97)
        r = np.flatnonzero(k & (prof > hi - 0.07))  # (dips in the middle of a saddle are still saddle)
        if len(r) < 16:
            return out
        i, j = r[0], r[-1]
        z = float(zz[j] - 0.45 * min(0.30, zz[j] - zz[i]))
        low = spec["crank"]["pos"][1] - spec["crank"]["r"] if spec.get("crank") else 0.1
        y = max(y, min(float(np.median(prof[r])) - 0.01, low + 0.81))  # (no higher than legs reach the lower pedal from)
        return {"seat": [0.0, round(y, 3), round(z, 3)]}
    start = int(np.argmin(np.abs(zz - (z - 0.12))))
    i = start  # forward along the saddle, to where it drops to the footboard or climbs the tank
    while i + 6 < len(prof) and zz[i] < 0.1 and abs(prof[i + 6] - prof[i]) < 0.035:
        i += 1
    z = min(z, float(zz[i]) - 0.15)
    if np.isnan(at(z)) or abs(at(z) - y) > 0.25:
        return out
    out["seat"] = [0.0, round(at(z), 3), round(z, 3)]
    if "seat2" in a:
        level = lambda q: np.ptp(prof[(np.abs(zz - q) < 0.04) & ~np.isnan(prof)]) < 0.07 and abs(at(q) - at(z)) < 0.30 if not np.isnan(at(q)) else False
        z2 = min(a["seat2"][2], z - 0.30)
        while z2 < z - 0.22 and not level(z2):  # (a short saddle, or the end of the tail: the pillion moves up)
            z2 += 0.01
        if level(z2):
            out["seat2"] = [0.0, round(at(z2), 3), round(z2, 3)]
    return out


def two_wheel_head(Z, C, x0, y0, step, H):
    """A motorbike's headlamp on the mirror line: the patch of glass and chrome under the bars. (y, w, h, z)"""
    yy = (np.arange(Z.shape[0]) + 0.5) * step + y0
    xx = (np.arange(Z.shape[1]) + 0.5) * step + x0
    front = np.nanmax(np.where((yy[:, None] > 0.45 * H) & (np.abs(xx) < 0.05), Z, np.nan))
    c = (C + C[:, ::-1]) / 2
    L = c.mean(2)
    m = _box(L, (3, 3))
    s = np.minimum(np.sqrt(np.maximum(_box(L * L, (3, 3)) - m * m, 0)) / 0.12, 1) + np.clip(L - 0.35, 0, 0.5)
    s *= np.clip(1.4 - (c.max(2) - c.min(2)) * 3, 0.1, 1) * (np.nan_to_num(Z, nan=-9) > front - 0.22) * (np.abs(xx) < 0.12)
    f = _box(s, (int(0.045 / step), int(0.06 / step)))[:, len(xx) // 2] - 0.8 * np.abs(yy - 0.74 * H) / H
    f = np.where((yy > 0.42 * H) & (yy < 0.92 * H), f, -9)
    i = int(np.argmax(f))
    g = Z[i - 8 : i + 9, len(xx) // 2 - 12 : len(xx) // 2 + 12]
    return dict(y=float(yy[i]), w=0.15, h=0.10, z=float(np.nanmax(g)) if (~np.isnan(g)).any() else float(front))


def load_edits(folder):
    """The edits by hand of `edits.json`, checked against the ranges the file gives (pipeline/edits.py)."""
    return E.check_all(E.load(folder / "edits.json"), "kinds", "vehicles")


def merged(edits, spec):
    """A vehicle's edit: its own values over those of its kind (chassis)."""
    out = {p: dict(v) for p, v in edits["kinds"].get(spec["chassis"], {}).items() if GEO.get(p, lambda s: True)(spec)}
    for p, v in edits["vehicles"].get(spec["id"], {}).items():
        out[p] = {**out.get(p, {}), **v}
    return {p: v for p, v in sorted(out.items()) if v}


# the parts measured on the body, and which vehicles have them; the others are looks, laid over without measuring
GEO = {**{k: (lambda s, k=k: k in s["plates"]) for k in ("plate_F", "plate_R")}, **{k: (lambda s: bool(s["plates"])) for k in ("head", "tail")},
       **{k: (lambda s, k=k: k in s["anchors"]) for k in ("seat", "seat2", "seat3", "seat4", "grip_l", "grip_r", "foot_l", "foot_r")}}


ON_BODY = ("plate_F", "plate_R", "head", "tail")  # looked up on the body; an anchor is only a point


def geo(hand):
    return {p: v for p, v in (hand or {}).items() if p in GEO}


def measured(got, part):
    """A part's values as the edits name them, from what fit() returned."""
    plates, lamps, anchors = got
    if part in plates:
        p = plates[part]
        size = {LONG: "long", SHORT: "short", MOTO: "moto"}[tuple(p["size"])]
        return {"x": p["pos"][0], "y": p["pos"][1], "tilt": round(-float(np.degrees(p["rot"][0])), 1), "size": size}
    if part in ("head", "tail"):
        return dict(zip("xy_wh", (lamps or {}).get(part, ())))
    return dict(zip("xyz", anchors.get(part, ())))


def shifted(hand, base):
    """The edit with its kind's shifts (dx, dy, dz: so much from the measured place) made places; a place given wins."""
    out = {}
    for part, v in hand.items():
        v, was = dict(v), measured(base, part)
        for c in "xyz":
            d = v.pop(f"d{c}", None)
            if d is not None and c in was:
                v.setdefault(c, round(was[c] + d, 4))
        out[part] = v
    return out


def looks(v, hand, own):
    """Paint choices, plate colour and add-ons of a manifest entry; `own` = the paints of catalog.py."""
    paints = []
    for i in range(6):
        e = hand.get(f"paint_{i + 1}", {})
        p = {**(own[i] if i < len(own) else {"name": "", "code": "", "hex": "", "finish": "solid"}), **{k: x for k, x in e.items() if k != "off"}}
        if p["hex"] and not e.get("off"):
            paints.append({**p, "name": p["name"] or f"Màu {i + 1}", "code": p["code"] or "-"})
    if not 1 <= len(paints) <= 6:
        raise ValueError(f"{v['id']}: phải còn ít nhất một màu sơn")
    v["paints"], v["colors"] = paints, [p["hex"] for p in paints]
    base = {p: b for p, b in v.get("base", {}).items() if p in GEO}
    for i, p in enumerate(own):
        if hand.get(f"paint_{i + 1}"):
            base[f"paint_{i + 1}"] = dict(p)
    v.update(base=base) if base else v.pop("base", None)
    for part, key in (("number", "number"), *((k, k) for k in ("taxi", "bar", "box"))):
        v.update({key: hand[part]}) if hand.get(part) else v.pop(key, None)


def _body(m, spec):
    """(whether the plate goes under the tail lamp of a two-wheeler's rear, view(side) = the body from the front or the rear, step, x0, y0)"""
    step, x0, y0, H = 0.004, -1.3, 0.05, spec["bbox_max"][1]
    rear = [m.node[f"{spec['id']}_{w['node']}"] for w in spec["wheels"]]
    two = spec["category"] in ("moto", "trike") and min(abs(M[0, 3]) for M in rear if M[2, 3] < 0) < 0.1
    return two, lambda s: view(m, s, x0, -x0, y0, min(1.95, H), step), step, x0, y0


def r4(*v):
    return [round(float(x), 4) for x in v]


def _hung(p, x=0.0):
    """The plate entry of what two_wheel_plate() found."""
    out = {"pos": r4(x, p["y"], -p["z"]), "rot": r4(np.arctan(p["slope"]), np.pi, 0), "size": list(MOTO)}
    return {**out, "arm": [r4(*q) for q in p["arm"]]} if p["arm"] else out


def _tail(q):
    return r4(0, q[0], -q[2], 0.12, max(0.05, min(0.1, 2 * q[1])))


def _pressed(p, side, x=0.0):
    """The plate entry of a board that seat() pressed on the body."""
    return {"pos": r4(x, p["y"], (1 if side == "F" else -1) * p["z"]), "rot": r4(np.arctan(p["slope"]), 0 if side == "F" else np.pi, 0), "size": [p["w"], p["h"]], "back": round(min(0.08, p["gap"]), 4)}


def fit(m, spec):
    """The `plates`, `lamps` and `anchors` of a manifest entry, measured on the model that ships."""
    # (always from the file's own places, so that a second run finds the same)
    own = {k: [round(float(c), 3) + 0.0 for c in m.node[f"{spec['id']}_{k}"][:3, 3]] for k in spec["anchors"] if f"{spec['id']}_{k}" in m.node}
    spec = {**spec, "anchors": {**spec["anchors"], **own}}
    anchors = {**spec["anchors"], **(saddle(m, spec) if spec["category"] in ("bicycle", "moto") else {})}
    if not spec["plates"]:
        return {}, None, anchors
    H = spec["bbox_max"][1]
    two, V, step, x0, y0 = _body(m, spec)
    plates, lamps = {}, {}
    if two:
        p = two_wheel_plate(m, spec)
        plates["plate_R"], lamps["tail"] = _hung(p), _tail(p["lamp"])
        q = two_wheel_head(*V("F")[:2], x0, y0, step, H)
        lamps["head"] = r4(0, q["y"], q["z"], q["w"], q["h"])
        return plates, lamps, anchors
    big = spec["category"] != "car"
    for s, key in (("F", "head"), ("R", "tail")):
        Z, C, _ = V(s)
        if f"plate_{s}" in spec["plates"]:
            only = (MOTO,) if spec["category"] == "trike" else None
            plates[f"plate_{s}"] = _pressed(car_plate(Z, C, x0, y0, step, s, 0.55 if big else 0.45 if s == "F" else 0.75, only=only), s)
        g = Z[int((0.45 * min(H, 1.9) - y0) / step)]
        half = np.nanpercentile(np.abs(np.where(np.isnan(g), np.nan, np.arange(len(g)) * step + x0)), 99)
        q = car_lamps(Z, C, x0, y0, step, s, half, min(H, 1.9))
        if q:
            lamps[key] = r4(q["x"], q["y"], q["z"] * (1 if s == "F" else -1), min(0.38, max(0.14, q["w"])), min(0.18, max(0.08, q["h"])))
    return plates, lamps, anchors


def place(m, spec, hand, auto):
    """`auto` (what fit() measured) with an edit by hand laid over it: only the parts of the edit are looked up on the body."""
    hand, (plates, lamps, anchors) = shifted(hand, auto), auto
    plates, lamps = dict(plates), dict(lamps or {})
    anchors = {k: [hand.get(k, {}).get(c, q) for c, q in zip("xyz", v)] for k, v in anchors.items()}
    if not any(k in hand for k in ON_BODY):
        return plates, lamps, anchors
    two, V, step, x0, y0 = _body(m, spec)
    for key in [k for k in ("plate_F", "plate_R") if k in hand]:
        e, was, s = hand[key], measured(auto, key), key[-1]
        if two:
            lean = np.radians(e["tilt"]) if "tilt" in e else 0.24
            p = two_wheel_plate(m, spec, lean, e["y"] + MOTO[1] / 2 * np.cos(lean) if "y" in e else None)
            plates[key], lamps["tail"] = _hung(p, e.get("x", 0)), _tail(p["lamp"])
            continue
        (w, h), y = {"long": LONG, "short": SHORT, "moto": MOTO}[e.get("size", was["size"])], e.get("y", was["y"])
        p = seat(V(s)[0], x0, y0, step, e.get("x", 0.0), y, w, h, -np.tan(np.radians(e["tilt"])) if "tilt" in e else None)
        if not p:
            raise ValueError(f"không có thân xe đằng sau biển số {'trước' if s == 'F' else 'sau'} ở độ cao {y} m")
        plates[key] = _pressed({**p, "y": y, "w": w, "h": h}, s, e.get("x", 0))
    for s, key in (("F", "head"), ("R", "tail")):
        if key in hand:
            x, y, _, w, h = [hand[key].get(c, q) for c, q in zip("xyzwh", lamps.get(key, [0, 0, 0, 0.2, 0.1]))]
            g = V(s)[0][int((y - 0.03 - y0) / step) : int((y + 0.03 - y0) / step), int((x - 0.03 - x0) / step) : int((x + 0.03 - x0) / step)]
            lamps[key] = r4(x, y, float(np.nanmax(g)) * (1 if s == "F" else -1), w, h)
    return plates, lamps, anchors


def faults(m, spec):
    """What does not fit on the model: plates that float, sink in, cover a lamp or stand in the tyre, lamps off the body,
    wheels off the ground or off their axle. Measured anew on the body, not taken from the search."""
    out = []
    vid, step, x0, y0 = spec["id"], 0.005, -1.3, 0.05
    lamps, plates = spec.get("lamps") or {}, spec["plates"]
    V = {}
    for s in "FR":
        if f"plate_{s}" in plates or lamps:
            V[s] = view(m, s, x0, -x0, y0, min(1.95, spec["bbox_max"][1]), step, skip=r"_interior$|_steering|_wheel|_kickstand", colour=False)[0]
    for name, p in plates.items():
        s = name[-1]
        o, (x, y, z), (w, h), k = (1 if s == "F" else -1), p["pos"], p["size"], np.tan(p["rot"][0])
        if not any(np.allclose((w, h), q) for q in (LONG, SHORT, MOTO)):
            out.append(f"{name}: khổ {w} × {h} m không đúng quy định")
        if abs(p["rot"][0]) > np.radians(31):
            out.append(f"{name}: nghiêng {np.degrees(abs(p['rot'][0])):.0f} độ")
        hh = h * np.cos(p["rot"][0])
        c0, c1, r0, r1 = (int(round(v / step)) for v in (x - w / 2 - x0, x + w / 2 - x0, y - hh / 2 - y0, y + hh / 2 - y0))
        yy = (np.arange(max(0, r0), r1) + 0.5) * step + y0
        g = (o * z + k * (yy - y))[:, None] - V[s][max(0, r0) : r1, c0:c1]  # the space between the plate's back and the body
        ok = ~np.isnan(g)
        if (g[ok] < -0.007).sum() > 0.02 * g.size:
            out.append(f"{name}: {(g[ok] < -0.007).sum() / g.size:.0%} biển chìm vào thân, sâu {-g[ok].min() * 100:.1f} cm")
        if p.get("arm"):
            (_, _), (ay, az) = p["arm"]
            t = m.tail_gap(ay, az * o)
            if t > 0.03:
                out.append(f"{name}: thanh đỡ còn cách thân {t * 100:.0f} cm")
            for wh in spec["wheels"]:
                c = m.node[f"{vid}_{wh['node']}"][:3, 3]
                e = [(y + q * h / 2 * np.cos(p["rot"][0]) - c[1], o * z + q * h / 2 * np.sin(p["rot"][0]) + c[2]) for q in (-1, 0, 1)]
                if abs(c[0]) < 0.1 and c[2] < 0 and min(np.hypot(*q) for q in e) < wh["r"] + 0.01:
                    out.append(f"{name}: chạm lốp")
        elif ok.mean() < 0.6:
            out.append(f"{name}: chỉ {ok.mean():.0%} biển có thân xe phía sau")
        else:
            near, far = np.percentile(g[ok], 3), np.percentile(g[ok], 95) - p.get("back", 0)
            if near > 0.015:
                out.append(f"{name}: lơ lửng cách thân {near * 100:.1f} cm")
            elif far > 0.03:
                out.append(f"{name}: một mép chìa ra {far * 100:.1f} cm")
        q = lamps.get("head" if s == "F" else "tail")
        if q and abs(abs(x) - q[0]) < w / 2 + q[3] * 0.3 and abs(y - q[1]) < h / 2 + q[4] / 2 - 0.02:
            out.append(f"{name}: che đèn {'trước' if s == 'F' else 'sau'}")
    for name, (x, y, z, w, h) in lamps.items():
        s = "F" if name == "head" else "R"
        g = V[s][int((y - h / 2 - y0) / step) : int((y + h / 2 - y0) / step) + 1, int((x - w / 2 - x0) / step) : int((x + w / 2 - x0) / step) + 1]
        d = float(np.nanmin(np.append(np.abs(g - abs(z)), 9)))  # (a lamp wraps round the corner: some of the body in its box is at its depth)
        if d > 0.02:
            out.append(f"{name}: cách thân {d * 100:.0f} cm")
    P = {}
    for n, t, _, _ in m.parts:
        P.setdefault(n, []).append(t.reshape(-1, 3))
    a = spec["anchors"]
    if spec["category"] in ("bicycle", "moto"):
        for k in ("seat", "seat2"):
            if k in a:
                q = view(m, "T", -0.05, 0.05, a[k][2] - 0.04, a[k][2] + 0.04, 0.005, skip=r"_wheel|_steer|_kickstand|_crank|_pedal|_glass$", depth=9, colour=False)[0]
                d = a[k][1] - (np.nanmax(q) if (~np.isnan(q)).any() else -9)
                if abs(d) > 0.11:
                    out.append(f"{k}: cách yên {d * 100:.0f} cm")
    if "grip_l" in a:
        d = np.linalg.norm(np.concatenate([v for vs in P.values() for v in vs]) - a["grip_l"], axis=1).min()
        if d > 0.06:
            out.append(f"tay nắm: cách tay lái {d * 100:.0f} cm")
    for wh in spec["wheels"]:
        n = f"{vid}_{wh['node']}"
        v, c = np.concatenate(P[n + "_mesh"]), m.node[n][:3, 3]
        lo, hi = v.min(0), v.max(0)
        if abs(lo[1]) > 0.02:
            out.append(f"{wh['node']}: cách mặt đất {lo[1] * 100:.1f} cm")
        if max(abs((lo + hi)[1:] / 2 - c[1:])) > 0.01 or abs((hi - lo)[2] / 2 - wh["r"]) > 0.02:
            out.append(f"{wh['node']}: lệch trục hoặc bán kính không phải {wh['r']} m")
    return out


def known(v, hand):
    """What fit() measured on this body before, read back from its manifest entry, or None when the entry no longer tells."""
    old, base = geo(v.get("edit")), v.get("base", {})
    if v.get("fit") != v["bytes"] or any(k in old or (k in hand and not v.get("lamps")) for k in ON_BODY):
        return None
    return v["plates"], v.get("lamps"), {k: [base.get(k, {}).get(c, q) for c, q in zip("xyz", p)] for k, p in v["anchors"].items()}


def _one(a):
    import warnings

    warnings.filterwarnings("ignore", "(All-NaN|Mean of empty)")
    path, spec, hand, again, check = a
    try:
        m, old = Model(path), geo(spec.get("edit"))
        body = lambda h: {k: h[k] for k in ON_BODY if k in h}
        same = not again and body(old) and body(old) == body(hand) and spec.get("fit") == spec["bytes"]
        if same:  # (its plates and lamps stay as they were set: only its anchors may have moved)
            hand = {k: v for k, v in hand.items() if k not in ON_BODY}
        auto = (None if again else known({**spec, "edit": {}} if same else spec, hand)) or fit(m, spec)
        plates, lamps, anchors = place(m, spec, hand, auto)
        # (what each edit covers)
        base = {p: {k: x for k, x in measured(auto, p).items() if k in v or f"d{k}" in v} for p, v in hand.items()}
        base |= {k: spec["base"][k] for k in ON_BODY if same and k in spec.get("base", {})}
        new = {**spec, "plates": plates, "anchors": anchors, "lamps": lamps if lamps and len(lamps) == 2 else None}  # (without lamps: the game's rule for the class)
        return spec["id"], (plates, new["lamps"], anchors, base), None, faults(m, new) if check else []
    except Exception as e:  # noqa: BLE001 - one bad model must not hide the other 462
        return spec["id"], None, f"{type(e).__name__}: {e}" if not isinstance(e, ValueError) else str(e), []


def main():
    import argparse
    import os
    from multiprocessing import Pool

    ap = argparse.ArgumentParser(description="Fit plates and lamps of the catalog vehicles on the bodies that ship, into manifest.json")
    ap.add_argument("--ids", help="measure only these again (default: those whose model or edit by hand changed since they were fitted)")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--dir", type=Path, default=ROOT / "web/assets/game/vehicles", help="where manifest.json and edits.json are")
    ap.add_argument("--models", type=Path, help="where the models are (default: --dir)")
    ap.add_argument("--faults", action="store_true", help="also list what does not fit on those measured")
    a = ap.parse_args()
    path = a.dir / "manifest.json"
    man = json.loads(path.read_text())
    V = man["vehicles"]
    edits = load_edits(a.dir)
    hand = {k: merged(edits, v) for k, v in V.items()}
    ids = a.ids.split(",") if a.ids else [k for k, v in V.items() if a.all or v.get("fit") != v["bytes"] or geo(v.get("edit")) != geo(hand[k])]
    jobs = [((a.models or a.dir) / V[k]["file"], V[k], geo(hand[k]), a.all or bool(a.ids), a.faults) for k in ids]
    bad, wrong = 0, {}
    with Pool(max(1, min(a.workers, len(jobs) or 1, os.cpu_count() or 1))) as pool:
        for k, got, err, wrong[k] in pool.imap_unordered(_one, jobs):
            if err:
                bad += 1
                print(f"{k}: {err}")
                continue
            V[k]["plates"], V[k]["anchors"], V[k]["fit"] = got[0], got[2], V[k]["bytes"]
            for key, x in (("lamps", got[1]), ("base", got[3])):
                V[k].update({key: x}) if x else V[k].pop(key, None)
    if bad:  # (an edit that cannot be: the manifest stays as it was)
        return True
    for k, v in V.items():
        looks(v, hand[k], BY_ID[k]["paints"] if k in BY_ID else v["paints"])
        v.update(edit=hand[k]) if hand[k] else v.pop("edit", None)
    for k in ids:
        for f in wrong[k]:
            print(f"fault {k}: {f}")
    path.write_text(json.dumps(man, indent=1, ensure_ascii=False))
    print(f"fitted {len(jobs) - bad} of {len(jobs)} vehicles")
    return False


if __name__ == "__main__":
    raise SystemExit(main())
