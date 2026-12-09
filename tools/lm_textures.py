"""Tileable surface detail textures for the role-play's 3D world: the tier-A landmark models and the street scene (its
ground, sidewalks, roads, parks, walls and roofs) share this one atlas. Procedural classes are original art (seeded;
numpy only, so Blender's own Python can draw them for the .blend and the previews); the street's main surfaces are CC0 1.0
photo scans (CC0 below: Poly Haven, ambientCG; THIRD_PARTY_NOTICES.md), their luminance and normals only.

    uv run --with numpy --with pillow python tools/lm_textures.py [--fetch]   # → web/assets/game/tex/lm_detail_{albedo,normal}.webp
    (then tools/ktx2_twins.py for the KTX2 twins; --fetch downloads the CC0 maps into data/raw/big/ground_tex/<id>/)

One atlas, 4 columns × 5 rows of T px: tile k - 1 is surface class k (SURFACES, codes 1..20; tools/blender/vnkit_lm.py
SURF holds the landmarks' 1..15, the street's materials name the rest: lmdraw.js SURF); the game's lmMaterial
(web/js/ext/game/lmdraw.js) lays them world-space triplanar,
TILE_M metres a tile. Albedo tiles are near-neutral detail maps (mean ~#ec) multiplied by the model's own vertex colour;
the normal map carries the tangent-space normal's x, y in R, G (OpenGL, +Y up in the image; z = sqrt(1 - x² - y²))
and the roughness variation in B (0.5 = the class's roughness). The base shapes follow game_textures.py (plaster, ngói mũi tiles, paving, grass).
"""
import sys
from pathlib import Path

import numpy as np

N = 256  # (a procedural tile's size, drawn here; the atlas holds T px tiles: procedural ones upscaled, scans at T)
T = 512
COLS, ROWS = 4, 5
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web/assets/game/tex"
SURFACES = ["plaster", "tiles", "yinyang", "brick", "stone", "wood", "paving", "moss", "metal", "glass", "lacquer", "gilt",
            "slate", "trim", "grass", "asphalt", "soil", "rooftile", "ton", "slab"]
TILE_M = {"plaster": 1.5, "tiles": 1.6, "yinyang": 1.6, "brick": 1.0, "stone": 2.4, "wood": 1.5, "paving": 1.6, "moss": 3.0,
          "metal": 2.0, "glass": 3.0, "lacquer": 1.5, "gilt": 1.0, "slate": 2.0, "trim": 2.0, "grass": 3.0, "asphalt": 4.0,
          "soil": 3.0, "rooftile": 2.6, "ton": 2.0, "slab": 2.0}  # (a scan's tile: its real size)
# the CC0 1.0 photo scans: class → (site, id, the albedo's luminance spread after the near-neutral finish)
CC0 = {"plaster": ("polyhaven", "plaster_grey_04", 0.06), "paving": ("polyhaven", "hexagonal_concrete_paving", 0.09),
       "grass": ("ambientcg", "Grass004", 0.07), "asphalt": ("polyhaven", "asphalt_04", 0.09), "soil": ("polyhaven", "park_dirt", 0.1),
       "rooftile": ("polyhaven", "clay_roof_tiles_03", 0.12), "ton": ("polyhaven", "box_profile_metal_sheet", 0.04),
       "slab": ("polyhaven", "granite_tile_04", 0.08)}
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


def metal(rng):
    """Brushed / weathered sheet metal: fine streaks along +u, a few dents and oxide blotches."""
    streak = blur(np.repeat(rng.standard_normal((N, 1)), N, 1), 1) * 0.5 + noise(rng, 120, 0.8) * 0.2
    ox = np.clip(noise(rng, 6) - 0.35, 0, 1)
    lum = streak * 0.05 - ox * 0.12
    return finish(lum), streak * 0.15 + noise(rng, 10) * 0.2, 1.5


def glass(rng):
    """Glass panes: near flat, a faint ripple and dust toward the bottom of the tile."""
    rip = noise(rng, 20, 1.5)
    return finish(rip * 0.03), rip * 0.1, 0.5


def lacquer(rng):
    """Lacquered wood: smooth, faint brush marks along +v, a little crazing."""
    brush = blur(np.repeat(rng.standard_normal((1, N)), N, 0), 1) * 0.4
    craze = blur(lines(rng, 10, 60, 0.6), 1)
    lum = brush * 0.04 - craze * 0.12 + noise(rng, 8) * 0.04
    return finish(lum), brush * 0.2 - craze * 0.6, 1.5


def gilt(rng):
    """Gold leaf: the leaf squares (8 a tile) catching light slightly differently, worn spots."""
    u, v, row, col, d = grid(8, 8, 0.0)
    tint = rng.normal(0, 0.04, (8, 8))[row, col]
    worn = np.clip(noise(rng, 10) - 0.5, 0, 1)
    lum = tint - (d < 0.8) * 0.05 - worn * 0.2 + noise(rng, 100, 1.0) * 0.03
    return finish(lum), tint * 2 - worn, 1.5


def slate(rng):
    """Slate / zinc roofs: standing seams every quarter tile down the slope (+v), slate courses across them."""
    y, x = np.mgrid[0:N, 0:N].astype(float)
    seam = np.exp(-(((x % (N / 4)) - 1.5) / 1.5) ** 2)
    course = (y % (N / 8)) / (N / 8)
    tint = rng.normal(0, 0.04, (8, 4))[(y // (N / 8)).astype(int), (x // (N / 4)).astype(int)]
    lum = tint + seam * 0.15 - (course < 0.06) * 0.1 + noise(rng, 70, 1.2) * 0.04
    return finish(lum), seam * 0.9 + course * 0.2 + noise(rng, 70, 1.2) * 0.05, 4


def trim(rng):
    """Smooth stucco trim: a faint trowel mottle."""
    m = noise(rng, 10) * 0.6 + noise(rng, 60, 1.2) * 0.4
    return finish(m * 0.06), m * 0.2, 2


def grass(rng):
    """Mown grass: blades, clover-dark clumps, a few bare patches."""
    clumps, fine = noise(rng, 16), noise(rng, 110, 0.9)
    blades = blur(lines(rng, 1200, 4, 0.2), 0)
    bare = np.clip(noise(rng, 5) - 0.6, 0, 1)
    lum = clumps * 0.1 + fine * 0.08 + blades * 0.12 + bare * 0.15
    return finish(lum, (0.98, 1.0, 0.97)), clumps * 0.3 + blades * 0.6 + fine * 0.2, 3


ROUGH = {"metal": 0.25, "ton": 0.25, "glass": 0.05, "lacquer": 0.12, "gilt": 0.2}  # (spread of the roughness variation; else 0.3)

GEN = {"metal": metal, "glass": glass, "lacquer": lacquer, "gilt": gilt, "slate": slate, "trim": trim, "grass": grass,
       "plaster": plaster, "tiles": tiles, "yinyang": yinyang, "brick": brick, "stone": stone, "wood": wood,
       "paving": paving, "moss": moss}


def maps(name):
    """(albedo N×N×3, normal N×N×3, roughness variation N×N 0..1 with mean 0.5), image rows top to bottom."""
    a, h, s = GEN[name](np.random.default_rng(SEED + SURFACES.index(name)))
    hh = h - h.mean()
    r = np.clip(0.5 - hh / (np.abs(hh).max() + 1e-9) * ROUGH.get(name, 0.3), 0, 1)  # (raised: smoother, worn; hollows: rougher)
    return a, normal_map(h, s), r


def scan(name, fetch=False):
    """A CC0 scan at T px: (near-neutral albedo, normal, roughness variation) as maps(); None without its files."""
    from PIL import Image
    sys.path.insert(0, str(ROOT / "tools"))
    import ground_textures as G
    site, sid, spread = CC0[name]
    d = G.fetch({"site": site, "id": sid}) if fetch else G.RAW / sid
    if not (d / "albedo.jpg").exists():
        return None
    img = lambda f, m: np.asarray(Image.open(d / f).convert(m).resize((T, T), Image.LANCZOS), dtype=np.float64) / 255  # noqa: E731
    lum, rough = img("albedo.jpg", "L"), img("rough.jpg", "L")
    lum = (lum - lum.mean()) * (2 * spread / (lum.std() + 1e-9))  # (finish halves it: the spread asked for)
    rr = rough - rough.mean()
    return finish(lum), img("normal.jpg", "RGB"), np.clip(0.5 + rr / (np.abs(rr).max() + 1e-9) * ROUGH.get(name, 0.3), 0, 1)


def up(a):
    """A procedural N px map to the atlas's T px (bicubic: the same metres a tile, smooth texels)."""
    from PIL import Image
    return np.dstack([np.asarray(Image.fromarray(a[..., i].astype(np.float32), "F").resize((T, T), Image.BICUBIC)) for i in range(a.shape[-1])])


def atlas(fetch=False):
    alb, nrm = np.full((ROWS * T, COLS * T, 3), 0.925), np.full((ROWS * T, COLS * T, 3), 0.5)
    for i, name in enumerate(SURFACES):
        m = scan(name, fetch) if name in CC0 else None
        if name in CC0 and m is None:
            sys.exit(f"missing the CC0 scan of {name} ({CC0[name][1]}): run with --fetch")
        a, n, r = m or maps(name)
        n = np.concatenate([n[..., :2], r[..., None]], -1)
        if m is None:
            a, n = up(a), up(n)
        row, c = i // COLS, i % COLS  # tile i at column c of row `row` counted from the BOTTOM (uv v up): image row ROWS - 1 - row
        alb[(ROWS - 1 - row) * T:(ROWS - row) * T, c * T:(c + 1) * T] = a
        nrm[(ROWS - 1 - row) * T:(ROWS - row) * T, c * T:(c + 1) * T] = n
    return np.clip(alb, 0, 1), np.clip(nrm, 0, 1)


def main():
    from PIL import Image
    alb, nrm = atlas("--fetch" in sys.argv)
    OUT.mkdir(parents=True, exist_ok=True)
    for kind, img, q in (("albedo", alb, 82), ("normal", nrm, 80)):  # (the WebP twin, for a page without the Basis transcoder: half size)
        p = OUT / f"lm_detail_{kind}.webp"
        im = Image.fromarray(np.round(img * 255).astype(np.uint8))
        im.resize((im.width // 2, im.height // 2), Image.LANCZOS).save(p, quality=q, method=6)
        print(p.relative_to(ROOT), p.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
