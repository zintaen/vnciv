"""Vietnamese Architectural Trim Sheet PBR Atlas (layout constants + UV helpers + procedural PBR generator).

Pure Python UV/material API (safe to import inside Blender or plain Python without numpy/PIL).
Run directly to bake the 3 WebP PBR maps into web/assets/game/tex/:

    uv run --with numpy --with pillow python tools/blender/vnkit_trim.py

Layout (1024 x 2048, glTF UV convention: v = 0 at top row, v = 1 at bottom row):
  Each horizontal band spans full width (u = 0..1, horizontally tileable with RepeatWrapping) and sits
  within a dedicated vertical [y, y + h] slice with 2 px vertical padding inside UV helpers to avoid
  bilinear/mipmap bleed across band borders.

Textures produced:
  - web/assets/game/tex/arch_trim_albedo.webp   (sRGB RGBA; alpha=1 everywhere except grille open gaps alpha=0)
  - web/assets/game/tex/arch_trim_normal.webp   (Linear RGB tangent-space OpenGL +Y up normal map)
  - web/assets/game/tex/arch_trim_orm.webp      (Linear RGB: R=AO, G=Roughness, B=Metalness per glTF 2.0 ORM)
"""
from pathlib import Path

TRIM_W = 1024
TRIM_H = 2048
SEED = 20261210

ROOT = Path(__file__).resolve().parents[2]
TEX_DIR = ROOT / "web" / "assets" / "game" / "tex"

TRIM_TEX = {
    "albedo": "tex/arch_trim_albedo.webp",
    "normal": "tex/arch_trim_normal.webp",
    "orm": "tex/arch_trim_orm.webp",
}

# Band table: name -> dict(x, y, w, h, tile_m=(tile_w, tile_h), roughness, metalness, cutout, mat, surf)
# Note: plaster, ton, shutter, stone, and shutter_roll use near-neutral light albedos so vertex colours /
# instance paints (paintA/paintB) tint them cleanly while preserving surface detail and baked AO.
BANDS = {
    "plaster": {
        "rect": (0, 0, 1024, 224),
        "tile_m": (3.2, 1.4),
        "roughness": 0.88,
        "metalness": 0.0,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "plaster",
    },
    "brick": {
        "rect": (0, 224, 1024, 224),
        "tile_m": (2.0, 0.9),
        "roughness": 0.90,
        "metalness": 0.0,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "brick",
    },
    "stone": {
        "rect": (0, 448, 1024, 224),
        "tile_m": (2.4, 1.1),
        "roughness": 0.82,
        "metalness": 0.0,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "stone",
    },
    "stone_plinth": {
        "rect": (0, 538, 1024, 134),
        "tile_m": (2.4, 0.7),
        "roughness": 0.84,
        "metalness": 0.0,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "stone",
    },
    "stone_cornice": {
        "rect": (0, 448, 1024, 90),
        "tile_m": (2.4, 0.45),
        "roughness": 0.78,
        "metalness": 0.0,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "trim",
    },
    "ton": {
        "rect": (0, 672, 1024, 192),
        "tile_m": (2.0, 1.2),
        "roughness": 0.38,
        "metalness": 0.72,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "metal",
    },
    "ngoi": {
        "rect": (0, 864, 1024, 256),
        "tile_m": (2.4, 1.2),
        "roughness": 0.72,
        "metalness": 0.0,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "tiles",
    },
    "shutter": {
        "rect": (0, 1120, 1024, 192),
        "tile_m": (1.6, 1.4),
        "roughness": 0.72,
        "metalness": 0.0,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "wood",
    },
    "glass": {
        "rect": (0, 1312, 1024, 256),
        "tile_m": (2.0, 1.6),
        "roughness": 0.10,
        "metalness": 0.25,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "glass",
    },
    "glass_pane": {
        "rect": (80, 1344, 360, 88),
        "tile_m": (1.0, 1.0),
        "roughness": 0.08,
        "metalness": 0.15,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "glass",
    },
    "grille": {
        "rect": (0, 1568, 1024, 224),
        "tile_m": (2.0, 1.1),
        "roughness": 0.46,
        "metalness": 0.85,
        "cutout": True,
        "mat": "arch_trim_cutout",
        "surf": "metal",
    },
    "grille_bar": {
        "rect": (0, 1568, 1024, 24),
        "tile_m": (2.0, 0.15),
        "roughness": 0.45,
        "metalness": 0.85,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "metal",
    },
    "shutter_roll": {
        "rect": (0, 1792, 1024, 256),
        "tile_m": (3.6, 2.4),
        "roughness": 0.42,
        "metalness": 0.65,
        "cutout": False,
        "mat": "arch_trim",
        "surf": "metal",
    },
}

# Canonical glTF 2.0 material slot order for Trim Sheet assets
TRIM_MATERIAL_NAMES = ("arch_trim", "arch_trim_cutout")


def trim_rect(band, pad_px=2.0):
    """Normalized glTF UV bounds (u0, v0, u1, v1) for `band`, inset vertically by `pad_px` to avoid bleed."""
    if band not in BANDS:
        raise KeyError(f"vnkit_trim: unknown band {band!r} (valid: {', '.join(BANDS)})")
    x, y, w, h = BANDS[band]["rect"]
    px = pad_px if w < TRIM_W else 0.0
    py = min(pad_px, h * 0.2)
    return (
        (x + px) / TRIM_W,
        (y + py) / TRIM_H,
        (x + w - px) / TRIM_W,
        (y + h - py) / TRIM_H,
    )


def trim_uv(band, s, t, clamp_u=False, pad_px=2.0):
    """Map local band coordinates (s, t) to glTF (u, v) where v=0 is top, v=1 is bottom.
    Full-width horizontal bands allow s outside 0..1 for seamless horizontal RepeatWrapping when clamp_u=False."""
    u0, v0, u1, v1 = trim_rect(band, pad_px=pad_px)
    if clamp_u or BANDS[band]["rect"][2] < TRIM_W:
        s = max(0.0, min(1.0, float(s)))
    else:
        s = float(s)
    t = max(0.0, min(1.0, float(t)))
    return (u0 + s * (u1 - u0), v0 + t * (v1 - v0))


def band_material(band):
    """Default glTF material slot name ('arch_trim' or 'arch_trim_cutout') for a trim band."""
    return BANDS[band]["mat"]


def band_tile(band):
    """Physical tile dimensions (width_m, height_m) for world-space UV projection."""
    return BANDS[band]["tile_m"]


def trim_material_defs(tex_prefix="", embedded_images=None):
    """Build glTF 2.0 resources dict {materials, textures, images, samplers} for the Architectural Trim Sheet.
    If `embedded_images` ({'albedo': bytes, 'normal': bytes, 'orm': bytes}) is provided, images are packed
    into the GLB; otherwise external URIs (`tex_prefix + TRIM_TEX[k]`, e.g. 'tex/arch_trim_albedo.webp') are used."""
    samplers = [
        {"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 33071},  # REPEAT U, CLAMP_TO_EDGE V
    ]
    images = []
    for k in ("albedo", "orm", "normal"):
        if embedded_images and k in embedded_images:
            images.append({"data": embedded_images[k], "mimeType": "image/webp", "name": f"arch_trim_{k}"})
        else:
            images.append({"uri": f"{tex_prefix}{TRIM_TEX[k]}", "mimeType": "image/webp", "name": f"arch_trim_{k}"})
    textures = [
        {"sampler": 0, "source": 0, "name": "arch_trim_albedo"},
        {"sampler": 0, "source": 1, "name": "arch_trim_orm"},
        {"sampler": 0, "source": 2, "name": "arch_trim_normal"},
    ]
    materials = {
        "arch_trim": {
            "name": "arch_trim",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicRoughnessTexture": {"index": 1},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": 2, "scale": 1.0},
            "occlusionTexture": {"index": 1, "strength": 1.0},
        },
        "arch_trim_cutout": {
            "name": "arch_trim_cutout",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicRoughnessTexture": {"index": 1},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": 2, "scale": 1.0},
            "occlusionTexture": {"index": 1, "strength": 1.0},
            "alphaMode": "MASK",
            "alphaCutoff": 0.45,
            "doubleSided": True,
        },
    }
    return {"samplers": samplers, "images": images, "textures": textures, "materials": materials}


# -----------------------------------------------------------------------------------------------------------
# Procedural PBR Trim Sheet Generator (numpy + Pillow, run directly)
# -----------------------------------------------------------------------------------------------------------

def _noise_x_tileable(rng, h, w, scale_x, scale_y, power=2.0):
    """2D fractal noise strictly periodic in X (and Y) for seamless horizontal trim tiling."""
    import numpy as np
    fx = np.fft.fftfreq(w)[None, :] * (w / scale_x)
    fy = np.fft.fftfreq(h)[:, None] * (h / scale_y)
    f = np.sqrt(fx * fx + fy * fy)
    amp = 1.0 / (1.0 + f ** power)
    amp[0, 0] = 0.0
    n = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((h, w))) * amp))
    return n / (np.abs(n).max() + 1e-9)


def _blur(a, r=1):
    import numpy as np
    out = a.copy()
    for _ in range(r):
        out = (out * 4 + np.roll(out, 1, 0) + np.roll(out, -1, 0) + np.roll(out, 1, 1) + np.roll(out, -1, 1)) / 8.0
    return out


def _normal_from_height(h, strength):
    """Height field (row 0 = top) -> OpenGL +Y-up tangent-space normal map in 0..1."""
    import numpy as np
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 0.5 * strength
    # Note: row index increases downward (-Y in OpenGL UV), so +Y up means dH/dy_up = h(row-1) - h(row+1)
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def _gen_plaster(rng, h, w):
    import numpy as np
    blotch = _noise_x_tileable(rng, h, w, 12, 12)
    grain = _noise_x_tileable(rng, h, w, 140, 60, 1.2)
    streak_col = _blur(rng.standard_normal((1, w)), 2) * np.clip(_noise_x_tileable(rng, h, w, 8, 2) + 0.2, 0, 1)
    y_norm = np.linspace(0, 1, h)[:, None]
    damp_foot = np.exp(-((1.0 - y_norm) * 5.0) ** 2) * 0.08
    lum = 0.90 + blotch * 0.055 + grain * 0.025 - np.clip(streak_col, 0, 1) * 0.05 - damp_foot
    alb = np.stack([lum * 1.0, lum * 0.99, lum * 0.97], -1)
    height = blotch * 0.25 + grain * 0.15 - np.clip(streak_col, 0, 1) * 0.2
    ao = np.clip(0.95 + blotch * 0.05 - damp_foot * 0.8, 0.72, 1.0)
    rough = np.clip(0.88 - blotch * 0.04 + damp_foot * 0.4, 0.75, 0.96)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 3.0), ao, rough, metal


def _gen_brick(rng, h, w):
    import numpy as np
    rows, cols = 8, 4
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    rh, cw = h / rows, w / cols
    row = (yy // rh).astype(int)
    xs = (xx + (row % 2) * cw * 0.5) % w
    col = (xs // cw).astype(int) % cols
    u, v = (xs % cw) / cw, (yy % rh) / rh
    d = np.minimum(np.minimum(u, 1 - u) * cw, np.minimum(v, 1 - v) * rh)
    mortar = d < 3.2
    bevel = np.clip((d - 2.2) / 4.0, 0, 1)
    tint = rng.normal(0, 0.06, (rows, cols))[row, col]
    burn = (rng.random((rows, cols)) < 0.14)[row, col] * -0.10
    grain = _noise_x_tileable(rng, h, w, 90, 45, 1.3)
    salt = np.clip(_noise_x_tileable(rng, h, w, 6, 4) - 0.5, 0, 1) * 0.12
    base_rgb = np.array([0.68, 0.34, 0.24])
    brick_col = base_rgb * (1.0 + tint[..., None] + burn[..., None] + grain[..., None] * 0.10) + salt[..., None]
    mortar_col = np.array([0.74, 0.71, 0.65]) + grain[..., None] * 0.04
    alb = np.where(mortar[..., None], mortar_col, brick_col)
    height = np.where(mortar, -0.45, bevel * 0.35 + grain * 0.08)
    ao = np.where(mortar, 0.58, 0.75 + bevel * 0.25)
    rough = np.where(mortar, 0.95, np.clip(0.88 - bevel * 0.04 + grain * 0.04, 0.78, 0.96))
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 4.5), ao, rough, metal


def _gen_stone(rng, h, w):
    import numpy as np
    # Upper 90 px: stepped cornice moulding; Lower 134 px: ashlar granite plinth blocks (3 rows x 3 cols)
    corn_h = 90
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    grain = _noise_x_tileable(rng, h, w, 120, 45, 1.1)
    blotch = _noise_x_tileable(rng, h, w, 10, 5)
    # Cornice profile along y in [0..corn_h)
    yc = np.clip(yy / corn_h, 0, 1)
    profile = (
        np.where(yc < 0.20, 0.75, 0.0)
        + np.where((yc >= 0.20) & (yc < 0.42), 0.60 - 0.35 * np.sin((yc - 0.20) / 0.22 * np.pi), 0.0)
        + np.where((yc >= 0.42) & (yc < 0.65), 0.45, 0.0)
        + np.where((yc >= 0.65) & (yc < 0.85), 0.25, 0.0)
        + np.where(yc >= 0.85, 0.10, 0.0)
    )
    # Dentil blocks on cornice band (0.42..0.65)
    dentil = ((yc >= 0.44) & (yc < 0.62)) & (((xx % 64) < 34))
    profile = np.where(dentil, profile + 0.18, profile)

    # Plinth ashlar blocks on y >= corn_h
    yp = np.maximum(0, yy - corn_h)
    ph = h - corn_h
    rows, cols = 3, 3
    rh, cw = ph / rows, w / cols
    row = np.clip((yp // rh).astype(int), 0, rows - 1)
    xs = (xx + (row % 2) * cw * 0.45) % w
    col = (xs // cw).astype(int) % cols
    u, v = (xs % cw) / cw, (yp % rh) / rh
    d = np.minimum(np.minimum(u, 1 - u) * cw, np.minimum(v, 1 - v) * rh)
    joint = d < 3.0
    bevel = np.clip(d / 6.0, 0, 1)
    btint = rng.normal(0, 0.04, (rows, cols))[row, col]
    plinth_h = np.where(joint, -0.45, 0.25 * bevel + grain * 0.07)

    is_corn = yy < corn_h
    height = np.where(is_corn, profile + grain * 0.03, plinth_h)
    lum = np.where(
        is_corn,
        0.78 + profile * 0.12 + grain * 0.03 + blotch * 0.03,
        np.where(joint, 0.50, 0.76 + btint + grain * 0.05 + blotch * 0.04),
    )
    alb = np.stack([lum * 1.0, lum * 0.99, lum * 0.96], -1)
    ao = np.where(
        is_corn,
        np.clip(0.70 + profile * 0.30, 0.62, 1.0),
        np.where(joint, 0.55, 0.78 + bevel * 0.22),
    )
    rough = np.where(is_corn, 0.78, np.where(joint, 0.92, 0.84)) + grain * 0.04
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 4.0), ao, np.clip(rough, 0.65, 0.96), metal


def _gen_ton(rng, h, w):
    import numpy as np
    # Corrugated metal: 16 vertical trapezoidal/sinusoidal ribs across width
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    waves = 16.0
    phase = (xx / w) * waves * 2 * np.pi
    rib = 0.5 + 0.5 * np.tanh(1.6 * np.sin(phase)) / np.tanh(1.6)
    fine = _noise_x_tileable(rng, h, w, 64, 24, 1.0) * 0.02
    lap_y = np.abs(yy - h * 0.5) < 2.2
    # Near-neutral silver metal so TONC vertex tints (blue/red/green/silver) read cleanly
    lum = 0.82 + (rib - 0.5) * 0.14 + fine - lap_y * 0.12
    alb = np.stack([lum * 0.98, lum * 0.99, lum * 1.01], -1)
    height = rib * 0.85 - lap_y * 0.15 + fine * 0.5
    ao = np.clip(0.68 + rib * 0.32 - lap_y * 0.15, 0.55, 1.0)
    rough = np.clip(0.36 + (1.0 - rib) * 0.08 + fine * 1.2, 0.25, 0.55)
    metal = np.full((h, w), 0.72)
    return alb, _normal_from_height(height, 5.5), ao, rough, metal


def _gen_ngoi(rng, h, w):
    import numpy as np
    # Ngói mũi / Vietnamese terracotta clay roof tiles: 4 overlapping courses x 8 tiles wide
    rows, per = 4, 8
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    rh, tw = h / rows, w / per
    row = (yy // rh).astype(int)
    xs = (xx + (row % 2) * tw * 0.5) % w
    col = (xs // tw).astype(int) % per
    u = (xs % tw) / tw * 2 - 1  # -1..1 across tile
    t = (yy % rh) / rh  # 0 top .. 1 bottom lip
    edge = 1.0 - 0.26 * (u ** 2)
    under = t > edge
    height = np.where(under, (t - edge) * 0.45, t * 0.75 + 0.28 * (1 - u ** 2))
    tint = rng.normal(0, 0.055, (rows, per))[row, col]
    grain = _noise_x_tileable(rng, h, w, 90, 35, 1.3)
    lichen = np.clip(_noise_x_tileable(rng, h, w, 10, 5) - 0.35, 0, 1) * 0.18
    shade = np.where(under, 0.22 * np.clip(1.0 - (t - edge) / 0.28, 0, 1), 0.0)
    joint = np.exp(-((np.abs(u) - 1.0) * tw / 2.0) ** 2) * (~under)
    base = np.array([0.70, 0.32, 0.20])
    alb = base * (1.0 + tint[..., None] + grain[..., None] * 0.08 + t[..., None] * 0.08 - shade[..., None] - joint[..., None] * 0.18)
    alb = alb * (1.0 - lichen[..., None] * np.array([0.35, 0.10, 0.45]))
    ao = np.clip(0.88 - shade * 1.4 - joint * 0.25 + t * 0.1, 0.42, 1.0)
    rough = np.clip(0.72 + lichen * 0.22 + grain * 0.05, 0.58, 0.92)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height + grain * 0.04, 4.5), ao, rough, metal


def _gen_shutter(rng, h, w):
    import numpy as np
    # 2 shutter leaves per width (512 px each), wooden stiles + horizontal angled louvers
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    leaf_w = w / 2.0
    lx = (xx % leaf_w) / leaf_w
    ly = yy / h
    frame = (lx < 0.11) | (lx > 0.89) | (ly < 0.10) | (ly > 0.90) | (np.abs(lx - 0.5) < 0.04)
    # 12 louver slats
    slat_n = 12.0
    slat_t = ((ly - 0.10) / 0.80 * slat_n) % 1.0
    slat_h = np.where(frame, 0.55, 0.20 + 0.55 * (1.0 - slat_t))
    slat_gap = (~frame) & (slat_t < 0.18)
    wood_grain = np.sin((yy * 0.25 + _noise_x_tileable(rng, h, w, 14, 6) * 5.0)) * 0.03
    lum = np.where(frame, 0.80, np.where(slat_gap, 0.42, 0.72 + (1.0 - slat_t) * 0.14)) + wood_grain
    alb = np.stack([lum * 1.0, lum * 0.97, lum * 0.91], -1)  # neutral warm timber so vertex tint paints green/teak cleanly
    ao = np.where(frame, 0.92, np.where(slat_gap, 0.40, 0.65 + 0.35 * (1.0 - slat_t)))
    rough = np.where(frame, 0.68, 0.74) + np.abs(wood_grain) * 0.5
    metal = np.zeros((h, w))
    return alb, _normal_from_height(slat_h, 5.0), ao, rough, metal


def _gen_glass(rng, h, w):
    import numpy as np
    # 2x2 window bay with chamfered frames/mullions and deep cool reflective panes
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    u = xx / w
    v = yy / h
    outer = (u < 0.055) | (u > 0.945) | (v < 0.06) | (v > 0.94)
    mullion = (np.abs(u - 0.5) < 0.032) | (np.abs(v - 0.52) < 0.035)
    sub_mull = (np.abs(u - 0.27) < 0.014) | (np.abs(u - 0.73) < 0.014)
    is_frame = outer | mullion | sub_mull
    # Subtle sky reflection gradient & interior depth tint on panes
    sky_grad = 0.18 + 0.14 * (1.0 - v) + 0.04 * np.sin((u * 3.0 + v * 2.0) * np.pi)
    noise = _noise_x_tileable(rng, h, w, 16, 8) * 0.025
    glass_rgb = np.stack([0.16 + sky_grad * 0.35 + noise, 0.25 + sky_grad * 0.50 + noise, 0.33 + sky_grad * 0.62 + noise], -1)
    frame_rgb = np.array([0.78, 0.77, 0.74]) + noise[..., None]
    alb = np.where(is_frame[..., None], frame_rgb, glass_rgb)
    height = np.where(outer, 0.75, np.where(mullion, 0.55, np.where(sub_mull, 0.35, 0.0)))
    ao = np.where(is_frame, 0.92, 0.78 + 0.18 * (1.0 - np.exp(-np.minimum(np.abs(u - 0.5), np.abs(v - 0.52)) * 24.0)))
    rough = np.where(is_frame, 0.42, 0.08)
    metal = np.where(is_frame, 0.70, 0.15)
    return alb, _normal_from_height(height, 4.0), ao, rough, metal


def _gen_grille(rng, h, w):
    import numpy as np
    # Top 24 px: solid wrought-iron top handrail bar (grille_bar sub-rect, alpha=1)
    # Below: wrought-iron balcony railing + Vietnamese geometric diamond/ring motif (alpha=1 on iron, 0 in open gaps)
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    u = xx / w
    v = yy / h
    bar_h = 24.0 / h
    top_bar = v < bar_h
    # Main horizontal rails + vertical balusters (16 per width)
    rails = (np.abs(v - 0.18) < 0.032) | (np.abs(v - 0.88) < 0.038) | (np.abs(v - 0.53) < 0.018)
    cell_u = (u * 16.0) % 1.0
    balusters = (cell_u < 0.14) | (cell_u > 0.86)
    # Diamond lattice inside mid zone (v in 0.22..0.84)
    du = np.abs((u * 8.0) % 1.0 - 0.5)
    dv = np.abs((v - 0.53) / 0.32)
    diamond = (v > 0.20) & (v < 0.86) & (np.abs((du + dv * 0.5) - 0.42) < 0.055)
    solid = top_bar | rails | balusters | diamond
    fine = _noise_x_tileable(rng, h, w, 40, 16) * 0.04
    alb = np.stack([0.24 + fine, 0.25 + fine, 0.27 + fine], -1)
    height = np.where(top_bar, 0.8, np.where(rails, 0.7, np.where(balusters | diamond, 0.55, 0.0)))
    ao = np.where(solid, 0.88, 0.45)
    rough = np.full((h, w), 0.46) + np.abs(fine)
    metal = np.full((h, w), 0.85)
    alpha = np.where(solid, 1.0, 0.0)
    return alb, _normal_from_height(height, 4.5), ao, np.clip(rough, 0.3, 0.7), metal, alpha


def _gen_shutter_roll(rng, h, w):
    import numpy as np
    # Rolling shop shutter (cửa cuốn): side guide channels + 18 horizontal interlocking steel slats + bottom lock bar
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    u = xx / w
    v = yy / h
    side_ch = (u < 0.04) | (u > 0.96)
    bot_bar = v > 0.90
    slat_n = 18.0
    st = (v / 0.90 * slat_n) % 1.0
    slat_prof = np.sin(st * np.pi) * 0.65
    slat_seam = st < 0.14
    # Perforated ventilation holes in upper-mid slats (slats 3..5)
    slat_idx = (v / 0.90 * slat_n).astype(int)
    perf = (~side_ch) & (slat_idx >= 3) & (slat_idx <= 5) & (st > 0.35) & (st < 0.65) & (((xx % 24) < 10))
    dust = np.clip((v - 0.65) / 0.35, 0, 1) * 0.14
    grain = _noise_x_tileable(rng, h, w, 80, 32) * 0.025
    lum = np.where(side_ch, 0.66, np.where(bot_bar, 0.62, np.where(perf, 0.25, np.where(slat_seam, 0.56, 0.78 + slat_prof * 0.12))))
    lum = lum - dust + grain
    alb = np.stack([lum * 0.99, lum * 0.99, lum * 1.00], -1)
    height = np.where(side_ch, 0.85, np.where(bot_bar, 0.90, np.where(perf, -0.3, slat_prof)))
    ao = np.where(perf, 0.35, np.where(slat_seam, 0.55, 0.78 + slat_prof * 0.22 - dust * 0.5))
    rough = np.clip(0.42 + dust * 1.5 + slat_seam * 0.15, 0.32, 0.75)
    metal = np.where(perf, 0.2, 0.65 * (1.0 - dust * 1.2))
    return alb, _normal_from_height(height, 4.5), ao, rough, metal


def build_trim_atlas(seed=SEED):
    """Render all 9 architectural bands into (albedo_rgba, normal_rgb, orm_rgb) float arrays in 0..1."""
    import numpy as np
    alb = np.ones((TRIM_H, TRIM_W, 4), dtype=np.float64)
    nrm = np.full((TRIM_H, TRIM_W, 3), 0.5, dtype=np.float64)
    nrm[..., 2] = 1.0
    orm = np.zeros((TRIM_H, TRIM_W, 3), dtype=np.float64)
    gens = {
        "plaster": _gen_plaster,
        "brick": _gen_brick,
        "stone": _gen_stone,
        "ton": _gen_ton,
        "ngoi": _gen_ngoi,
        "shutter": _gen_shutter,
        "glass": _gen_glass,
        "grille": _gen_grille,
        "shutter_roll": _gen_shutter_roll,
    }
    for idx, (name, fn) in enumerate(gens.items()):
        x, y, w, h = BANDS[name]["rect"]
        rng = np.random.default_rng(seed + idx * 97)
        res = fn(rng, h, w)
        if len(res) == 6:
            a, n, ao, r, m, al = res
        else:
            a, n, ao, r, m = res
            al = np.ones((h, w), dtype=np.float64)
        alb[y:y + h, x:x + w, :3] = np.clip(a, 0, 1)
        alb[y:y + h, x:x + w, 3] = np.clip(al, 0, 1)
        nrm[y:y + h, x:x + w, :] = np.clip(n, 0, 1)
        orm[y:y + h, x:x + w, 0] = np.clip(ao, 0, 1)
        orm[y:y + h, x:x + w, 1] = np.clip(r, 0.04, 1)
        orm[y:y + h, x:x + w, 2] = np.clip(m, 0, 1)
    return alb, nrm, orm


def main():
    import numpy as np
    from PIL import Image
    alb, nrm, orm = build_trim_atlas()
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    specs = (
        ("arch_trim_albedo.webp", alb, "RGBA", dict(quality=84, alpha_quality=92, method=6)),
        ("arch_trim_normal.webp", nrm, "RGB", dict(quality=82, method=6)),
        ("arch_trim_orm.webp", orm, "RGB", dict(quality=84, method=6)),
    )
    for fname, arr, mode, kw in specs:
        p = TEX_DIR / fname
        u8 = np.round(arr * 255).astype(np.uint8)
        Image.fromarray(u8, mode=mode).save(p, **kw)
        sz = p.stat().st_size
        flag = " [>= 200 KiB CDN]" if sz >= 200 * 1024 else " [< 200 KiB git-safe]"
        print(f"{p.relative_to(ROOT)}: {u8.shape[1]}x{u8.shape[0]} {mode}, {sz} bytes{flag}")


if __name__ == "__main__":
    main()
