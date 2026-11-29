"""Procedural tileable detail textures for the tier-A landmark models (original art, seeded; numpy only, so Blender's
own Python can draw them for the .blend and the previews).

    uv run --with numpy --with pillow python tools/lm_textures.py      # → web/assets/game/tex/lm_detail_{albedo,normal}.webp

One atlas, 4 × 2 tiles of 256 px, in the order of SURFACES (the surface classes 1..8 of tools/blender/vnkit_lm.py
SURF; the game's lmMaterial (web/js/ext/game/assets.js) lays them world-space triplanar, TILE_M metres a tile).
Albedo tiles are near-neutral detail maps (mean ~#ec) multiplied by the model's own vertex colour; normals are tangent
space, OpenGL (+Y up in the image). The base shapes follow game_textures.py (plaster, ngói mũi tiles, paving, grass).
"""
from pathlib import Path

import numpy as np

N = 256
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web/assets/game/tex"
SURFACES = ["plaster", "tiles", "yinyang", "brick", "stone", "wood", "paving", "moss"]
TILE_M = {"plaster": 2.0, "tiles": 1.6, "yinyang": 1.6, "brick": 1.0, "stone": 2.4, "wood": 1.5, "paving": 3.2, "moss": 3.0}
SEED = 20261130


def noise(rng, scale, power=2.0):
    f = np.fft.fftfreq(N)[:, None] ** 2 + np.fft.fftfreq(N)[None, :] ** 2
    f = np.sqrt(f) * N / scale
    amp = 1.0 / (1.0 + f ** power)
    amp[0, 0] = 0
    n = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * amp))
    return n / (np.abs(n).max() + 1e-9)


def lines(rng, count, steps, jitter):
    m = np.zeros((N, N))
    for _ in range(count):
        x, y, a = rng.uniform(0, N), rng.uniform(0, N), rng.uniform(0, 2 * np.pi)
        for _ in range(steps):
            a += rng.normal(0, jitter)
            x, y = x + np.cos(a), y + np.sin(a)
            m[int(y) % N, int(x) % N] = 1
    return m


def blur(a, r=1):
    for _ in range(r):
        a = (a * 4 + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 8
    return a


def normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 0.5 * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def finish(lum, tint=(1, 1, 1), target=0.925):
    lum = lum - lum.mean()
    rgb = np.clip(target + lum[..., None] * 0.5, 0, 1) * np.array(tint)
    return np.clip(rgb * (target / rgb.mean()), 0, 1)


def grid(rows, cols, offset=0.5):
    """Running-bond cells: (u, v in 0..1 inside the cell, row, col, distance to the cell edge in px)."""
    y, x = np.mgrid[0:N, 0:N].astype(float)
    rh, cw = N / rows, N / cols
    row = (y // rh).astype(int)
    xs = (x + (row % 2) * cw * offset) % N
    col = (xs // cw).astype(int)
    u, v = (xs % cw) / cw, (y % rh) / rh
    d = np.minimum(np.minimum(u, 1 - u) * cw, np.minimum(v, 1 - v) * rh)
    return u, v, row, col % cols, d


def plaster(rng):
    """Aged lime plaster: blotches, fine grain, hairline cracks, rain streaks running down (the image's +v is up)."""
    blotch, grain = noise(rng, 6), noise(rng, 90, 1.2)
    cracks = blur(lines(rng, 6, 80, 0.35), 1)
    streak = blur(np.repeat(rng.standard_normal((1, N)), N, 0) * (noise(rng, 3) > 0.1), 2) * 0.5
    lum = blotch * 0.16 + grain * 0.07 - cracks * 0.35 - np.clip(streak, 0, 1) * 0.12
    return finish(lum), blotch * 0.5 + grain * 0.3 - cracks * 1.2, 6


def tiles(rng):
    """Ngói mũi (fish-scale clay tiles), as game_textures.py."""
    y, x = np.mgrid[0:N, 0:N].astype(float)
    rows, per = 4, 8
    rh, tw = N / rows, N / per
    row = (y // rh).astype(int)
    xs = (x + (row % 2) * tw / 2) % N
    col = (xs // tw).astype(int)
    u = (xs % tw) / tw * 2 - 1
    t = (y % rh) / rh
    edge = 1 - 0.28 * u ** 2
    under = t > edge
    h = np.where(under, (t - edge) * 0.5, t * 0.8 + 0.25 * (1 - u ** 2))
    shade = np.where(under, 0.15 * (1 - (t - edge) / 0.3).clip(0, 1), 0)
    tint = rng.normal(0, 0.05, (rows, per))[row, col]
    grain, lichen = noise(rng, 70, 1.3), np.clip(noise(rng, 8) - 0.3, 0, 1)
    lum = tint + grain * 0.05 + t * 0.06 - shade - lichen * 0.15
    return finish(lum, (1.0, 0.985, 0.97)), h + grain * 0.04, 4


def yinyang(rng):
    """Ngói âm dương: rows of concave (âm) channels and convex (dương) cover tiles running down the slope (+v), the
    courses overlapping every quarter; dark lichen in the channels."""
    y, x = np.mgrid[0:N, 0:N].astype(float)
    cols = 8
    cw = N / cols
    u = (x % cw) / cw  # 0..1 across a pair: channel then cover
    cover = np.abs(u - 0.75) < 0.2
    prof = np.where(cover, np.sqrt(np.clip(1 - ((u - 0.75) / 0.2) ** 2, 0, 1)) * 0.9 + 0.2,
                    0.25 - 0.25 * np.sqrt(np.clip(1 - ((u - 0.25) / 0.3) ** 2, 0, 1)))
    course = (y % (N / 4)) / (N / 4)
    lap = np.exp(-((course - 0.02) * 30) ** 2)
    tint = rng.normal(0, 0.04, (4, cols))[(y // (N / 4)).astype(int), (x // cw).astype(int)]
    dirt = np.clip(noise(rng, 10) * 0.8 - 0.1, 0, 1) * (~cover)
    lum = tint + prof * 0.18 - lap * 0.18 - dirt * 0.22 + noise(rng, 80, 1.3) * 0.05
    return finish(lum, (1.0, 0.98, 0.965)), prof + course * 0.15 - lap * 0.3, 5


def brick(rng):
    """Brick in running bond: 16 courses, 4 bricks a course (25 × 6 cm on a 1 m tile), sunk lime mortar."""
    u, v, row, col, d = grid(16, 4)
    mortar = d < 1.6
    tint = rng.normal(0, 0.07, (16, 4))[row, col]
    burn = (rng.random((16, 4)) < 0.12)[row, col] * -0.12
    grain, salt = noise(rng, 60, 1.3), np.clip(noise(rng, 5) - 0.45, 0, 1)
    lum = np.where(mortar, 0.18, tint + burn + grain * 0.08) + salt * 0.2
    h = np.where(mortar, -0.4, 0.2 + grain * 0.08) + np.clip(d / 3, 0, 1) * 0.2
    return finish(lum, (1.0, 0.98, 0.96)), h, 5


def stone(rng):
    """Dressed stone blocks (ashlar, 6 courses × 3 blocks on a 2.4 m tile), weathered edges, darker joints."""
    u, v, row, col, d = grid(6, 3, 0.37)
    joint = d < 1.4
    tint = rng.normal(0, 0.05, (6, 3))[row, col]
    grain, pits, stain = noise(rng, 90, 1.1), (noise(rng, 120, 0.8) > 0.55) * 1.0, noise(rng, 4)
    lum = np.where(joint, -0.2, tint + grain * 0.07 - pits * 0.05) + stain * 0.08 - np.exp(-d / 3) * 0.05
    h = np.where(joint, -0.5, 0.3 + grain * 0.1 - pits * 0.1) + np.clip(d / 6, 0, 1) * 0.3
    return finish(lum), h, 4


def wood(rng):
    """Planks running up the image (+v), 4 a tile, with grain, a knot or two and dark joints."""
    y, x = np.mgrid[0:N, 0:N].astype(float)
    pw = N / 4
    k = (x // pw).astype(int)
    u = (x % pw) / pw
    warp = noise(rng, 6) * 6
    rings = np.sin((x + warp * 3 + k * 37) * 0.9 + noise(rng, 20) * 4) * 0.5 + 0.5
    joint = np.minimum(u, 1 - u) * pw < 1.2
    tint = rng.normal(0, 0.05, 4)[k]
    lum = tint + rings * 0.08 + noise(rng, 100, 1.0) * 0.03 - joint * 0.3
    return finish(lum, (1.0, 0.975, 0.95)), rings * 0.2 - joint * 0.6, 3


def paving(rng):
    u, v, row, col, d = grid(8, 8, 0.0)
    grout = d < 1.5
    tint = rng.normal(0, 0.05, (8, 8))[row, col]
    grain = noise(rng, 80, 1.2)
    lum = tint + grain * 0.06 - grout * 0.25
    return finish(lum, (1.0, 0.99, 0.98)), np.clip(d / 4, 0, 1) * 0.8 + grain * 0.06 - grout * 0.3, 5


def moss(rng):
    clumps, fine = noise(rng, 12), noise(rng, 100, 1.0)
    blades = blur(lines(rng, 700, 6, 0.3), 0)
    lum = clumps * 0.12 + fine * 0.07 + blades * 0.1
    return finish(lum, (0.985, 1.0, 0.975)), clumps * 0.5 + fine * 0.2 + blades * 0.5, 3


GEN = {"plaster": plaster, "tiles": tiles, "yinyang": yinyang, "brick": brick, "stone": stone, "wood": wood,
       "paving": paving, "moss": moss}


def maps(name):
    """(albedo N×N×3, normal N×N×3), 0..1, image rows top to bottom."""
    a, h, s = GEN[name](np.random.default_rng(SEED + SURFACES.index(name)))
    return a, normal_map(h, s)


def atlas():
    alb, nrm = np.zeros((2 * N, 4 * N, 3)), np.zeros((2 * N, 4 * N, 3))
    for i, name in enumerate(SURFACES):
        a, n = maps(name)
        r, c = i // 4, i % 4  # tile i at column c of row r counted from the BOTTOM (uv v up), so image row 1 - r
        alb[(1 - r) * N:(2 - r) * N, c * N:(c + 1) * N] = a
        nrm[(1 - r) * N:(2 - r) * N, c * N:(c + 1) * N] = n
    return alb, nrm


def main():
    from PIL import Image
    alb, nrm = atlas()
    OUT.mkdir(parents=True, exist_ok=True)
    for kind, img, q in (("albedo", alb, 82), ("normal", nrm, 90)):
        p = OUT / f"lm_detail_{kind}.webp"
        Image.fromarray(np.round(img * 255).astype(np.uint8)).save(p, quality=q, method=6)
        print(p.relative_to(ROOT), p.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
