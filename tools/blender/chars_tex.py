"""Procedural textures for the people (no photographs, no scans, no third-party images):

    uv run --with pillow --with numpy python tools/blender/chars_tex.py        # → web/assets/game/chars/tex/

* skin_{tier}.webp      MakeHuman's body UV layout: rgb = albedo detail (a multiplier around 1/1.18 of the vertex colour:
                        pores, fine blotches, freckles on the face, brow hairs, lip lines), a = roughness.
* skinn_{tier}.webp     tangent-space normal map of the same (pores, lip lines, knuckle and brow creases).
* fabric_{tier}.webp    4 × 2 tiles (humans.FABRICS order: cotton, silk, denim, khaki, hivis, plastic, weave, leather):
                        rgb = albedo multiplier (paints and fabric colours stay in the vertex colours), a = roughness.
* fabricn_{tier}.webp   tangent-space normal maps of the tiles (weaves, twill, mesh, grain).
* hair_{tier}.webp      a strand atlas for hair cards: rgb = shade along / across the strands, a = coverage.
* face_f.webp / facen_f.webp  the face tier ("f", real quality, figures near the eye only): head UVs of
                        humans.Dresser.face(): albedo detail + roughness, normal.
Tiers: "s" (phones, half size), "m", and "f" (faces, loaded on demand); tex/lod.json lists files, sizes and bytes (the look stream's tiers can map
"clean" → s, "real" → m). Deterministic (fixed seeds).
"""
import json
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "web", "assets", "game", "chars", "tex")
FABRICS = ["cotton", "silk", "denim", "khaki", "hivis", "plastic", "weave", "leather"]
rng = np.random.default_rng(7)


def noise(n, cells, seed):
    """Tileable value noise in 0..1 (bicubic-smoothed lattice)."""
    r = np.random.default_rng(seed).random((cells, cells))
    x = np.arange(n) * cells / n
    i0 = np.floor(x).astype(int)
    t = x - i0
    t = t * t * (3 - 2 * t)
    i1 = (i0 + 1) % cells
    a = r[i0][:, i0] * (1 - t)[None, :] + r[i0][:, i1] * t[None, :]
    b = r[i1][:, i0] * (1 - t)[None, :] + r[i1][:, i1] * t[None, :]
    return a * (1 - t)[:, None] + b * t[:, None]


def fbm(n, base, octaves, seed):
    out, amp, tot = np.zeros((n, n)), 1.0, 0.0
    for o in range(octaves):
        out += amp * noise(n, base * 2 ** o, seed + o)
        tot += amp
        amp *= 0.5
    return out / tot


def normal_from(h, strength):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nz = 1 / np.sqrt(gx * gx + gy * gy + 1)
    return np.stack([-gx * nz, gy * nz, nz], -1) * 0.5 + 0.5


def save(img, name, q=72):
    path = os.path.join(OUT, name)
    Image.fromarray(np.clip(img * 255 + 0.5, 0, 255).astype(np.uint8)).save(path, "WEBP", quality=q, method=6)
    return os.path.getsize(path)


def dots(n, count, rmin, rmax, seed, mask=None):
    """Small soft dots (pores, freckles); mask (n×n 0..1) thins them."""
    r = np.random.default_rng(seed)
    out = np.zeros((n, n))
    yy, xx = np.mgrid[-4:5, -4:5]
    for _ in range(count):
        x, y = r.integers(0, n, 2)
        if mask is not None and r.random() > mask[y, x]:
            continue
        rad = r.uniform(rmin, rmax)
        k = np.exp(-(xx ** 2 + yy ** 2) / (2 * rad * rad))
        ys, xs = (y + yy) % n, (x + xx) % n
        out[ys, xs] = np.maximum(out[ys, xs], k)
    return out


# --- skin, in MakeHuman's UV layout -----------------------------------------------------------------------------------
def region_maps(n):
    """Face regions splatted into UV space from MakeHuman's own targets (humans.base())."""
    import humans as HU
    B = HU.base()
    vals = {"face": (B.W18[:, HU.BI["head"]] + B.W18[:, HU.BI["jaw"]]).clip(0, 1), "brow": B.brow, "lips": B.lips,
            "hands": B.W18[:, [HU.BI[b] for b in HU.BONES if b.split("_")[0] in HU.FINGERS or b.startswith("hand")]].sum(1),
            "nose": B.nose}
    maps = {k: np.zeros((n, n)) for k in vals}
    cnt = np.zeros((n, n))
    for f in B.body_faces:
        uvs = B.fuv[tuple(int(i) for i in f)]
        for vi, (u, v) in zip(f, uvs):
            x, y = int(u * (n - 1)), int(v * (n - 1))  # (image row = v: the GLB stores 1 − v and TextureLoader flips)
            for k in maps:
                maps[k][y, x] += vals[k][vi]
            cnt[y, x] += 1
    from_counts = cnt > 0
    for k in maps:
        m = np.where(from_counts, maps[k] / np.maximum(cnt, 1), 0)
        w = from_counts.astype(float)
        for _ in range(6):  # spread into the gaps between the splats (blur, normalised by coverage)
            m = sum(np.roll(np.roll(m, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
            w = sum(np.roll(np.roll(w, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
        maps[k] = np.where(w > 1e-3, m / np.maximum(w, 1e-3), 0).clip(0, 1)
    return maps


def skin(n, R):
    """Clean, even skin: only pore-scale detail (a few % at most), soft brow strokes, a lip line, and a normal map that
    carries pores plus the soft relief of lips and nose."""
    fine = fbm(n, 96, 2, 21)
    pores = dots(n, int(n * n * 0.025), 0.45, 0.8, 31)
    a = 1 - 0.012 * (fine - 0.5) - 0.015 * pores
    col = np.stack([a, a * 0.99, a * 0.985], -1)
    def blur(m, k=2):
        for _ in range(k):
            m = sum(np.roll(np.roll(m, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
        return m
    # brows: soft strokes (a darker multiple of the vertex colour, which already darkens the brow region)
    br = blur(R["brow"] ** 1.3, 2)
    strokes = blur((np.sin(np.add.outer(np.arange(n) * 0.7, np.arange(n) * 2.2)) * 0.5 + 0.5) ** 4, 1)
    col *= (1 - 0.12 * (br * strokes).clip(0, 1))[..., None]  # (only a hint of strokes: the brow shape is in the mesh)
    # lips: a slightly deeper edge (the mask's slope) and faint vertical lines
    lp = blur(R["lips"], 2)
    edge = np.clip(np.hypot(np.roll(lp, 1, 0) - np.roll(lp, -1, 0), np.roll(lp, 1, 1) - np.roll(lp, -1, 1)) * 4, 0, 1)
    lines = (np.sin(np.arange(n) * 1.9)[None, :] * 0.5 + 0.5) ** 3
    col *= (1 - 0.1 * edge - 0.03 * lp * lines)[..., None]
    rough = 0.58 + 0.06 * pores - 0.2 * lp
    h = -0.25 * pores + 0.9 * blur(lp, 3) + 0.6 * blur(R["nose"], 4) - 0.08 * lp * lines
    nm = normal_from(h, 0.22)
    return np.concatenate([col / 1.18, rough[..., None]], -1).clip(0, 1), nm


# --- fabrics (tileable 2-D patterns) ----------------------------------------------------------------------------------
def tile(kind, n):
    y, x = np.mgrid[0:n, 0:n] / n * 2 * np.pi
    f = fbm(n, 4, 3, 100 + FABRICS.index(kind))
    if kind == "cotton":  # plain weave
        warp, weft = np.sin(x * 48) * 0.5 + 0.5, np.sin(y * 48) * 0.5 + 0.5
        h = np.where((np.floor(x * 48 / np.pi) + np.floor(y * 48 / np.pi)) % 2 == 0, warp, weft)
        alb, rough = 0.9 + 0.08 * h - 0.05 * (f - 0.5), 0.9 - 0.04 * h
    elif kind == "silk":  # smooth with fine threads along the warp
        h = (np.sin(x * 160) * 0.5 + 0.5) * 0.15
        alb, rough = 0.97 + 0.03 * h, 0.42 + 0.06 * h
    elif kind == "denim":  # 3/1 twill, white weft speckle
        tw = np.sin((x + y) * 40) * 0.5 + 0.5
        sp = (fbm(n, 32, 2, 5) > 0.62).astype(float)
        h = tw
        alb, rough = 0.8 + 0.12 * tw + 0.12 * sp, 0.85
    elif kind == "khaki":  # fine twill
        tw = np.sin((x * 2 + y) * 30) * 0.5 + 0.5
        h = tw
        alb, rough = 0.9 + 0.07 * tw - 0.04 * (f - 0.5), 0.88
    elif kind == "hivis":  # knitted mesh
        hole = ((np.sin(x * 40) * np.sin(y * 40)) > 0.55).astype(float)
        h = 1 - hole
        alb, rough = 1 - 0.25 * hole, 0.7
    elif kind == "plastic":  # thin film with creases
        cr = np.abs(np.sin(x * 3 + 4 * f) * np.sin(y * 2 - 3 * f))
        h = cr
        alb, rough = 0.95 + 0.05 * cr, 0.25 + 0.15 * cr
    elif kind == "weave":  # palm leaves laid in strips, with veins
        strip = np.sin(x * 12) * 0.5 + 0.5
        vein = (np.sin(x * 96) * 0.5 + 0.5) ** 8
        h = strip * 0.6 + vein * 0.4
        alb, rough = 0.86 + 0.1 * strip - 0.08 * vein + 0.05 * (f - 0.5), 0.8
    else:  # leather grain
        g = fbm(n, 24, 3, 9)
        h = g
        alb, rough = 0.88 + 0.12 * g, 0.55 + 0.2 * g
    a = np.broadcast_to(np.asarray(alb, float), (n, n))
    return np.stack([a, a, a, np.broadcast_to(np.asarray(rough, float), (n, n))], -1), normal_from(np.asarray(h, float), 0.5)


def fabrics(t):
    A = np.zeros((2 * t, 4 * t, 4))
    N = np.zeros((2 * t, 4 * t, 3))
    for i, k in enumerate(FABRICS):
        a, nm = tile(k, t)
        r, c = divmod(i, 4)
        A[r * t:(r + 1) * t, c * t:(c + 1) * t] = a
        N[r * t:(r + 1) * t, c * t:(c + 1) * t] = nm
    return A, N


# --- hair strands for cards ------------------------------------------------------------------------------------------
def hair(n):
    """Strands run along v (the card's length): coverage thins toward the tip (v = 1), shade varies across."""
    u = np.arange(n) / n
    v = np.arange(n)[:, None] / n
    r = np.random.default_rng(3)
    cov = np.zeros((n, n))
    shade = np.zeros((n, n))
    for _ in range(140):
        x0, w, ln = r.random(), r.uniform(0.004, 0.012), r.uniform(0.6, 1.0)
        wav = 0.01 * np.sin(v * r.uniform(4, 9) + r.random() * 6)
        d = np.abs(((u[None, :] - x0 - wav + 0.5) % 1) - 0.5)
        s = np.clip(1 - d / w, 0, 1) * (v < ln) * np.clip((ln - v) / 0.15, 0, 1)
        cov = np.maximum(cov, s)
        shade = np.maximum(shade, s * r.uniform(0.75, 1.0))
    col = np.stack([shade, shade, shade], -1) * 0.9 + 0.1
    return np.concatenate([col, cov[..., None]], -1)


# --- the face tier "f": head UVs of humans.Dresser.face() (cylindrical round the head, aligned on the eyes) ----------
def face_maps(n):
    """Region masks in the face tier's UV space, splatted from the reference body (MakeHuman CC0 targets + the brow
    band and lash line of humans.Dresser)."""
    import humans as HU
    B = HU.base()
    V = HU.skeleton()["V"]
    D = HU.Dresser(V)
    region = D.inbody & (D.headw > 0.5)
    eye = V[B.eye_obj[1]]
    zc = (V[region, 2].max() + V[region, 2].min()) / 2
    ey = eye[:, 1].mean()
    idx = np.nonzero(region)[0]
    u = np.clip(0.5 + np.arctan2(V[idx, 0], V[idx, 2] - zc) / 3.8, 0, 1)
    v = np.clip(0.55 + (V[idx, 1] - ey) / 0.3, 0, 1)
    d = np.sqrt(((V[idx, None, :] - eye[None, :, :]) ** 2).sum(2)).min(1)
    vals = {"lips": B.lips[idx], "brow": D.brow_band()[idx], "cheek": B.cheek[idx], "nose": B.nose[idx],
            "lash": np.clip(1 - (d - 0.001) / 0.003, 0, 1) * (V[idx, 1] > eye[:, 1].mean() - 0.004),
            "tzone": ((np.abs(V[idx, 0]) < 0.035) & (V[idx, 1] > ey + 0.015)).astype(float) + B.nose[idx],
            "jaw": B.W18[idx, HU.BI["jaw"]]}
    maps = {k: np.zeros((n, n)) for k in vals}
    cnt = np.zeros((n, n))
    xs, ys = (u * (n - 1)).astype(int), (v * (n - 1)).astype(int)  # (image row = v, as region_maps)
    for k in maps:
        np.add.at(maps[k], (ys, xs), vals[k])
    np.add.at(cnt, (ys, xs), 1)
    out = {}
    for k, m in maps.items():
        w = (cnt > 0).astype(float)
        m = np.where(cnt > 0, m / np.maximum(cnt, 1), 0)
        for _ in range(3):
            m = sum(np.roll(np.roll(m, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
            w = sum(np.roll(np.roll(w, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
        out[k] = np.where(w > 1e-3, m / np.maximum(w, 1e-3), 0).clip(0, 1)
    return out


def face_tex(n):
    """Close-range face detail (× the vertex colours, which carry the tone, lips and brows already): fine pores,
    slight warmth on cheeks and nose, brow hairs as short strokes along the arch, a lip texture with vertical lines and a
    defined edge, a thin lash line; roughness lower on the T-zone and lips. Normal: pores, lip lines, brow hairs."""
    R = {k: np.asarray(Image.fromarray((m * 65535).astype(np.uint16)).resize((n, n), Image.BICUBIC), float) / 65535
         for k, m in face_maps(128).items()}  # (masks splatted at 128², smooth, then enlarged: no dotted splats)
    R = {k: m.clip(0, 1) for k, m in R.items()}
    fine = fbm(n, 160, 2, 71)
    pores = dots(n, int(n * n * 0.03), 0.4, 0.8, 73)
    a = 1 - 0.01 * (fine - 0.5) - 0.02 * pores
    col = np.stack([a, a * 0.99, a * 0.985], -1)
    col *= (1 + np.stack([0.025, -0.004, -0.01]) * (R["cheek"] + R["nose"] * 0.7)[..., None])
    # brows: strokes slanting up and out from the inner end
    yy, xx = np.mgrid[0:n, 0:n] / n
    sl = np.where(xx > 0.5, 1, -1)
    hairs = (np.sin(yy * 2100 + sl * xx * 700 + 3 * fbm(n, 48, 2, 79)) * 0.5 + 0.5) ** 2  # fine lines along the arch
    br = np.clip((R["brow"] - 0.3) / 0.45, 0, 1)
    br = br * br * (3 - 2 * br)  # (a crisper edge than the splat)
    strokes = hairs
    col *= (1 - (br * (0.34 + 0.08 * hairs)).clip(0, 0.45))[..., None]
    lp = R["lips"]
    edge = np.clip(np.hypot(np.roll(lp, 1, 0) - np.roll(lp, -1, 0), np.roll(lp, 1, 1) - np.roll(lp, -1, 1)) * 6, 0, 1)
    lines = (np.sin(xx * n * 1.3) * 0.5 + 0.5) ** 3
    col *= (1 - 0.14 * edge - 0.05 * lp * lines)[..., None]
    col *= (1 - 0.5 * R["lash"])[..., None]
    rough = 0.62 - 0.12 * R["tzone"].clip(0, 1) - 0.25 * lp + 0.05 * pores
    h = -0.3 * pores + 0.25 * br * strokes - 0.1 * lp * lines
    return np.concatenate([col / 1.18, rough[..., None]], -1).clip(0, 1), normal_from(h, 0.3)


def main():
    os.makedirs(OUT, exist_ok=True)
    files = {}
    for tier, sz, t in (("m", 512, 256), ("s", 256, 128)):  # skin size, fabric tile size
        R = region_maps(sz)
        a, nm = skin(sz, R)
        files[f"skin_{tier}"] = dict(file=f"skin_{tier}.webp", size=[sz, sz], bytes=save(a, f"skin_{tier}.webp"))
        files[f"skinn_{tier}"] = dict(file=f"skinn_{tier}.webp", size=[sz, sz], bytes=save(nm, f"skinn_{tier}.webp"))
        A, N = fabrics(t)
        files[f"fabric_{tier}"] = dict(file=f"fabric_{tier}.webp", size=[4 * t, 2 * t], bytes=save(A, f"fabric_{tier}.webp"))
        files[f"fabricn_{tier}"] = dict(file=f"fabricn_{tier}.webp", size=[4 * t, 2 * t], bytes=save(N, f"fabricn_{tier}.webp"))
        h = hair(t)
        files[f"hair_{tier}"] = dict(file=f"hair_{tier}.webp", size=[t, t], bytes=save(h, f"hair_{tier}.webp", 90))
    fa, fn_ = face_tex(1024)
    files["face_f"] = dict(file="face_f.webp", size=[1024, 1024], bytes=save(fa, "face_f.webp", 78))
    files["facen_f"] = dict(file="facen_f.webp", size=[1024, 1024], bytes=save(fn_[::2, ::2], "facen_f.webp", 75))
    files["facen_f"]["size"] = [512, 512]
    tiers = {t: {k[:-2]: v for k, v in files.items() if k.endswith("_" + t)} for t in ("s", "m", "f")}
    lod = {"format": "webp (rgba; a = roughness for skin and fabric, coverage for hair); normals tangent-space, +y up",
           "source": "tools/blender/chars_tex.py: procedural, own work (no photographs, scans or third-party images)",
           "fabrics": FABRICS, "fabric_grid": [4, 2], "tiers": tiers,
           "bytes": {t: sum(v["bytes"] for v in tiers[t].values()) for t in tiers},
           "ktx2": None}
    with open(os.path.join(OUT, "lod.json"), "w") as f:
        json.dump(lod, f, indent=1)
        f.write("\n")
    print(json.dumps(lod["bytes"]))


if __name__ == "__main__":
    main()
