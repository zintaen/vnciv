"""Vietnamese Architectural Trim Sheet PBR Atlases (layout constants + UV helpers + procedural PBR generators).

Pure Python UV/material API (safe to import inside Blender or plain Python without numpy/PIL).
Run directly to bake the 4 x 2048x2048 PBR trim sheets (plus legacy 1024x2048 arch_trim) into web/assets/game/tex/:

    uv run --with numpy --with pillow python tools/blender/vnkit_trim.py

Sheets produced:
  - trim_heritage_{albedo,normal,orm}.webp   (2048x2048): Di sản truyền thống
  - trim_indochine_{albedo,normal,orm}.webp  (2048x2048): Đông Dương / Phố cũ
  - trim_modern_{albedo,normal,orm}.webp     (2048x2048): Nhà ống / Phố hiện đại
  - trim_highland_{albedo,normal,orm}.webp   (2048x2048): Chăm / Khmer / Tây Nguyên
  - arch_trim_{albedo,normal,orm}.webp       (1024x2048): Legacy shared trim sheet (kept for compatibility)

glTF UV convention: v = 0 at top row, v = 1 at bottom row.
Each horizontal band spans full width (u = 0..1, horizontally tileable with RepeatWrapping) and sits
within a dedicated vertical [y, y + h] slice with 2 px vertical padding inside UV helpers to avoid
bilinear/mipmap bleed across band borders.
"""
import argparse
from pathlib import Path

TRIM_W = 1024
TRIM_H = 2048
SHEET_W = 2048
SHEET_H = 2048
SEED = 20261210

ROOT = Path(__file__).resolve().parents[2]
TEX_DIR = ROOT / "web" / "assets" / "game" / "tex"

SHEETS = ("heritage", "indochine", "modern", "highland")
ALL_SHEETS = ("arch_trim", *SHEETS)

TRIM_TEX = {
    "albedo": "tex/arch_trim_albedo.webp",
    "normal": "tex/arch_trim_normal.webp",
    "orm": "tex/arch_trim_orm.webp",
}


def sheet_tex(sheet="arch_trim"):
    """Return {'albedo': ..., 'normal': ..., 'orm': ...} relative URIs for a trim sheet."""
    s = norm_sheet(sheet)
    prefix = "arch_trim" if s == "arch_trim" else f"trim_{s}"
    return {k: f"tex/{prefix}_{k}.webp" for k in ("albedo", "normal", "orm")}


def norm_sheet(sheet=None):
    """Normalize sheet alias ('heritage' | 'trim_heritage' | None/'arch_trim') -> canonical key."""
    if sheet is None or sheet == "arch_trim":
        return "arch_trim"
    s = str(sheet)
    if s.startswith("trim_"):
        s = s[5:]
    if s not in SHEETS:
        raise KeyError(f"vnkit_trim: unknown sheet {sheet!r} (valid: {', '.join(ALL_SHEETS)})")
    return s


def sheet_prefix(sheet=None):
    s = norm_sheet(sheet)
    return "arch_trim" if s == "arch_trim" else f"trim_{s}"


def sheet_size(sheet=None):
    s = norm_sheet(sheet)
    return (TRIM_W, TRIM_H) if s == "arch_trim" else (SHEET_W, SHEET_H)


# -----------------------------------------------------------------------------------------------------------
# Band Tables
# -----------------------------------------------------------------------------------------------------------
# Legacy 1024x2048 arch_trim bands (backwards-compatible)
BANDS = {
    "plaster": {"rect": (0, 0, 1024, 224), "tile_m": (3.2, 1.4), "roughness": 0.88, "metalness": 0.0, "cutout": False, "mat": "arch_trim", "surf": "plaster"},
    "brick": {"rect": (0, 224, 1024, 224), "tile_m": (2.0, 0.9), "roughness": 0.90, "metalness": 0.0, "cutout": False, "mat": "arch_trim", "surf": "brick"},
    "stone": {"rect": (0, 448, 1024, 224), "tile_m": (2.4, 1.1), "roughness": 0.82, "metalness": 0.0, "cutout": False, "mat": "arch_trim", "surf": "stone"},
    "stone_plinth": {"rect": (0, 538, 1024, 134), "tile_m": (2.4, 0.7), "roughness": 0.84, "metalness": 0.0, "cutout": False, "mat": "arch_trim", "surf": "stone"},
    "stone_cornice": {"rect": (0, 448, 1024, 90), "tile_m": (2.4, 0.45), "roughness": 0.78, "metalness": 0.0, "cutout": False, "mat": "arch_trim", "surf": "trim"},
    "ton": {"rect": (0, 672, 1024, 192), "tile_m": (2.0, 1.2), "roughness": 0.38, "metalness": 0.72, "cutout": False, "mat": "arch_trim", "surf": "metal"},
    "ngoi": {"rect": (0, 864, 1024, 256), "tile_m": (2.4, 1.2), "roughness": 0.72, "metalness": 0.0, "cutout": False, "mat": "arch_trim", "surf": "tiles"},
    "shutter": {"rect": (0, 1120, 1024, 192), "tile_m": (1.6, 1.4), "roughness": 0.72, "metalness": 0.0, "cutout": False, "mat": "arch_trim", "surf": "wood"},
    "glass": {"rect": (0, 1312, 1024, 256), "tile_m": (2.0, 1.6), "roughness": 0.10, "metalness": 0.25, "cutout": False, "mat": "arch_trim", "surf": "glass"},
    "glass_pane": {"rect": (80, 1344, 360, 88), "tile_m": (1.0, 1.0), "roughness": 0.08, "metalness": 0.15, "cutout": False, "mat": "arch_trim", "surf": "glass"},
    "grille": {"rect": (0, 1568, 1024, 224), "tile_m": (2.0, 1.1), "roughness": 0.46, "metalness": 0.85, "cutout": True, "mat": "arch_trim_cutout", "surf": "metal"},
    "grille_bar": {"rect": (0, 1568, 1024, 24), "tile_m": (2.0, 0.15), "roughness": 0.45, "metalness": 0.85, "cutout": False, "mat": "arch_trim", "surf": "metal"},
    "shutter_roll": {"rect": (0, 1792, 1024, 256), "tile_m": (3.6, 2.4), "roughness": 0.42, "metalness": 0.65, "cutout": False, "mat": "arch_trim", "surf": "metal"},
}

# Sheet 1 (2048x2048): trim_heritage — Di sản truyền thống
HERITAGE_BANDS = {
    "ngoi_mui_hai": {"rect": (0, 0, 2048, 256), "tile_m": (3.2, 1.6), "roughness": 0.72, "metalness": 0.0, "cutout": False, "mat": "trim_heritage", "surf": "tiles"},
    "ngoi_am_duong": {"rect": (0, 256, 2048, 256), "tile_m": (3.2, 1.6), "roughness": 0.68, "metalness": 0.0, "cutout": False, "mat": "trim_heritage", "surf": "yinyang"},
    "go_lim": {"rect": (0, 512, 2048, 256), "tile_m": (2.4, 1.4), "roughness": 0.66, "metalness": 0.0, "cutout": False, "mat": "trim_heritage", "surf": "wood"},
    "da_ong": {"rect": (0, 768, 2048, 256), "tile_m": (2.4, 1.2), "roughness": 0.92, "metalness": 0.0, "cutout": False, "mat": "trim_heritage", "surf": "brick"},
    "gach_bat_trang": {"rect": (0, 1024, 2048, 256), "tile_m": (2.4, 1.2), "roughness": 0.84, "metalness": 0.0, "cutout": False, "mat": "trim_heritage", "surf": "paving"},
    "vua_voi_reu": {"rect": (0, 1280, 2048, 256), "tile_m": (3.2, 1.6), "roughness": 0.90, "metalness": 0.0, "cutout": False, "mat": "trim_heritage", "surf": "plaster"},
    "son_thep_vang": {"rect": (0, 1536, 2048, 256), "tile_m": (2.4, 1.2), "roughness": 0.48, "metalness": 0.35, "cutout": False, "mat": "trim_heritage", "surf": "gilt"},
    "son_thep_frieze": {"rect": (0, 1536, 2048, 128), "tile_m": (2.4, 0.6), "roughness": 0.36, "metalness": 0.65, "cutout": False, "mat": "trim_heritage", "surf": "gilt"},
    "be_da_cham": {"rect": (0, 1664, 2048, 128), "tile_m": (2.4, 0.6), "roughness": 0.82, "metalness": 0.0, "cutout": False, "mat": "trim_heritage", "surf": "stone"},
    "cua_buc_ban": {"rect": (0, 1792, 2048, 256), "tile_m": (2.4, 2.2), "roughness": 0.68, "metalness": 0.0, "cutout": True, "mat": "trim_heritage_cutout", "surf": "wood"},
    "cua_buc_ban_panel": {"rect": (0, 1920, 2048, 128), "tile_m": (2.4, 1.1), "roughness": 0.68, "metalness": 0.0, "cutout": False, "mat": "trim_heritage", "surf": "wood"},
}

# Sheet 2 (2048x2048): trim_indochine — Đông Dương / Phố cũ
INDOCHINE_BANDS = {
    "tuong_vang_kem": {"rect": (0, 0, 2048, 256), "tile_m": (3.6, 1.8), "roughness": 0.88, "metalness": 0.0, "cutout": False, "mat": "trim_indochine", "surf": "plaster"},
    "cua_chop_xanh": {"rect": (0, 256, 2048, 256), "tile_m": (1.8, 1.6), "roughness": 0.68, "metalness": 0.0, "cutout": False, "mat": "trim_indochine", "surf": "wood"},
    "ngoi_ta_reu": {"rect": (0, 512, 2048, 256), "tile_m": (2.8, 1.4), "roughness": 0.78, "metalness": 0.0, "cutout": False, "mat": "trim_indochine", "surf": "tiles"},
    "phao_chi": {"rect": (0, 768, 2048, 256), "tile_m": (2.8, 1.2), "roughness": 0.78, "metalness": 0.0, "cutout": False, "mat": "trim_indochine", "surf": "trim"},
    "phao_chi_cornice": {"rect": (0, 768, 2048, 112), "tile_m": (2.8, 0.5), "roughness": 0.76, "metalness": 0.0, "cutout": False, "mat": "trim_indochine", "surf": "trim"},
    "phao_chi_plinth": {"rect": (0, 880, 2048, 144), "tile_m": (2.8, 0.7), "roughness": 0.82, "metalness": 0.0, "cutout": False, "mat": "trim_indochine", "surf": "stone"},
    "gach_bong": {"rect": (0, 1024, 2048, 256), "tile_m": (1.6, 0.8), "roughness": 0.58, "metalness": 0.0, "cutout": False, "mat": "trim_indochine", "surf": "paving"},
    "kinh_khung_go": {"rect": (0, 1280, 2048, 256), "tile_m": (2.0, 1.8), "roughness": 0.14, "metalness": 0.15, "cutout": False, "mat": "trim_indochine", "surf": "glass"},
    "lan_can_sat": {"rect": (0, 1536, 2048, 256), "tile_m": (2.4, 1.1), "roughness": 0.45, "metalness": 0.85, "cutout": True, "mat": "trim_indochine_cutout", "surf": "metal"},
    "lan_can_tay_vin": {"rect": (0, 1536, 2048, 28), "tile_m": (2.4, 0.14), "roughness": 0.44, "metalness": 0.85, "cutout": False, "mat": "trim_indochine", "surf": "metal"},
    "bong_gio_co": {"rect": (0, 1792, 2048, 256), "tile_m": (1.6, 0.8), "roughness": 0.84, "metalness": 0.0, "cutout": True, "mat": "trim_indochine_cutout", "surf": "stone"},
}

# Sheet 3 (2048x2048): trim_modern — Nhà ống / Phố hiện đại
MODERN_BANDS = {
    "ton_chong_nong": {"rect": (0, 0, 2048, 256), "tile_m": (2.4, 1.4), "roughness": 0.36, "metalness": 0.74, "cutout": False, "mat": "trim_modern", "surf": "metal"},
    "gach_op_granite": {"rect": (0, 256, 2048, 256), "tile_m": (2.4, 1.2), "roughness": 0.28, "metalness": 0.05, "cutout": False, "mat": "trim_modern", "surf": "stone"},
    "son_ngoai_that": {"rect": (0, 512, 2048, 256), "tile_m": (3.6, 1.8), "roughness": 0.78, "metalness": 0.0, "cutout": False, "mat": "trim_modern", "surf": "plaster"},
    "cua_cuon": {"rect": (0, 768, 2048, 256), "tile_m": (3.6, 2.6), "roughness": 0.40, "metalness": 0.70, "cutout": False, "mat": "trim_modern", "surf": "metal"},
    "khung_kinh_nhom": {"rect": (0, 1024, 2048, 256), "tile_m": (2.4, 1.8), "roughness": 0.12, "metalness": 0.28, "cutout": False, "mat": "trim_modern", "surf": "glass"},
    "inox": {"rect": (0, 1280, 2048, 256), "tile_m": (2.0, 1.0), "roughness": 0.22, "metalness": 0.92, "cutout": False, "mat": "trim_modern", "surf": "metal"},
    "chuong_cop": {"rect": (0, 1536, 2048, 256), "tile_m": (2.0, 1.2), "roughness": 0.42, "metalness": 0.85, "cutout": True, "mat": "trim_modern_cutout", "surf": "metal"},
    "chuong_cop_bar": {"rect": (0, 1536, 2048, 28), "tile_m": (2.0, 0.14), "roughness": 0.40, "metalness": 0.85, "cutout": False, "mat": "trim_modern", "surf": "metal"},
    "bong_gio_hien_dai": {"rect": (0, 1792, 2048, 256), "tile_m": (1.6, 0.8), "roughness": 0.84, "metalness": 0.0, "cutout": True, "mat": "trim_modern_cutout", "surf": "stone"},
}

# Sheet 4 (2048x2048): trim_highland — Chăm / Khmer / Tây Nguyên
HIGHLAND_BANDS = {
    "gach_cham": {"rect": (0, 0, 2048, 256), "tile_m": (2.4, 1.2), "roughness": 0.90, "metalness": 0.0, "cutout": False, "mat": "trim_highland", "surf": "brick"},
    "sa_thach_cham": {"rect": (0, 256, 2048, 256), "tile_m": (2.4, 1.2), "roughness": 0.86, "metalness": 0.0, "cutout": False, "mat": "trim_highland", "surf": "stone"},
    "phu_dieu_khmer": {"rect": (0, 512, 2048, 256), "tile_m": (2.4, 1.0), "roughness": 0.38, "metalness": 0.68, "cutout": False, "mat": "trim_highland", "surf": "gilt"},
    "phu_dieu_khmer_band": {"rect": (0, 512, 2048, 128), "tile_m": (2.4, 0.5), "roughness": 0.36, "metalness": 0.72, "cutout": False, "mat": "trim_highland", "surf": "gilt"},
    "ngoi_khmer": {"rect": (0, 768, 2048, 256), "tile_m": (2.4, 1.2), "roughness": 0.52, "metalness": 0.0, "cutout": False, "mat": "trim_highland", "surf": "tiles"},
    "tranh_la": {"rect": (0, 1024, 2048, 256), "tile_m": (2.8, 1.4), "roughness": 0.95, "metalness": 0.0, "cutout": False, "mat": "trim_highland", "surf": "grass"},
    "tranh_la_eave": {"rect": (0, 1152, 2048, 128), "tile_m": (2.8, 0.7), "roughness": 0.95, "metalness": 0.0, "cutout": False, "mat": "trim_highland", "surf": "grass"},
    "go_nha_san": {"rect": (0, 1280, 2048, 256), "tile_m": (2.4, 1.4), "roughness": 0.78, "metalness": 0.0, "cutout": False, "mat": "trim_highland", "surf": "wood"},
    "trinh_tuong": {"rect": (0, 1536, 2048, 256), "tile_m": (3.2, 1.6), "roughness": 0.94, "metalness": 0.0, "cutout": False, "mat": "trim_highland", "surf": "plaster"},
    "phen_tre": {"rect": (0, 1792, 2048, 256), "tile_m": (2.0, 1.2), "roughness": 0.74, "metalness": 0.0, "cutout": False, "mat": "trim_highland", "surf": "wood"},
}

SHEET_BANDS = {
    "arch_trim": BANDS,
    "heritage": HERITAGE_BANDS,
    "indochine": INDOCHINE_BANDS,
    "modern": MODERN_BANDS,
    "highland": HIGHLAND_BANDS,
}

# Canonical glTF 2.0 material slot names
TRIM_MATERIAL_NAMES = tuple(
    name for s in ALL_SHEETS for p in (sheet_prefix(s),) for name in (p, f"{p}_cutout")
)


def resolve_band(band, sheet=None):
    """Resolve `(sheet_key, band_name, band_dict)` from `band` and optional `sheet`.
    When `sheet` is None, searches `arch_trim` (`BANDS`) first for backwards compatibility,
    then checks the 4 named sheets (`heritage`, `indochine`, `modern`, `highland`)."""
    if sheet is not None:
        s = norm_sheet(sheet)
        tbl = SHEET_BANDS[s]
        if band not in tbl:
            raise KeyError(f"vnkit_trim: unknown band {band!r} in sheet {s!r} (valid: {', '.join(tbl)})")
        return s, band, tbl[band]
    if band in BANDS:
        return "arch_trim", band, BANDS[band]
    for s in SHEETS:
        tbl = SHEET_BANDS[s]
        if band in tbl:
            return s, band, tbl[band]
    raise KeyError(f"vnkit_trim: unknown band {band!r}")


def trim_rect(band, pad_px=2.0, sheet=None):
    """Normalized glTF UV bounds (u0, v0, u1, v1) for `band`, inset vertically by `pad_px` to avoid bleed."""
    s, _, info = resolve_band(band, sheet=sheet)
    tw, th = sheet_size(s)
    x, y, w, h = info["rect"]
    px = pad_px if w < tw else 0.0
    py = min(pad_px, h * 0.2)
    return (
        (x + px) / tw,
        (y + py) / th,
        (x + w - px) / tw,
        (y + h - py) / th,
    )


def trim_uv(band, s, t, clamp_u=False, pad_px=2.0, sheet=None):
    """Map local band coordinates (s, t) to glTF (u, v) where v=0 is top, v=1 is bottom.
    Full-width horizontal bands allow s outside 0..1 for seamless horizontal RepeatWrapping when clamp_u=False."""
    sh, _, info = resolve_band(band, sheet=sheet)
    tw, _ = sheet_size(sh)
    u0, v0, u1, v1 = trim_rect(band, pad_px=pad_px, sheet=sh)
    if clamp_u or info["rect"][2] < tw:
        s = max(0.0, min(1.0, float(s)))
    else:
        s = float(s)
    t = max(0.0, min(1.0, float(t)))
    return (u0 + s * (u1 - u0), v0 + t * (v1 - v0))


def band_material(band, sheet=None):
    """Default glTF material slot name ('arch_trim' / 'trim_<sheet>' or '*_cutout') for a trim band."""
    _, _, info = resolve_band(band, sheet=sheet)
    return info["mat"]


def band_tile(band, sheet=None):
    """Physical tile dimensions (width_m, height_m) for world-space UV projection."""
    _, _, info = resolve_band(band, sheet=sheet)
    return info["tile_m"]


def trim_material_defs(tex_prefix="", embedded_images=None, sheets=None):
    """Build glTF 2.0 resources dict {materials, textures, images, samplers} for one or more Trim Sheets.
    If `embedded_images` is provided:
      - {'albedo': bytes, ...} applies to 'arch_trim' (legacy single-sheet caller), OR
      - {'heritage': {'albedo': bytes, ...}, ...} provides per-sheet embedded bytes.
    Otherwise external URIs (`tex_prefix + sheet_tex(s)[k]`, e.g. 'tex/trim_heritage_albedo.webp') are used."""
    use_sheets = tuple(dict.fromkeys(norm_sheet(s) for s in (sheets or ALL_SHEETS)))
    samplers = [
        {"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 33071},  # REPEAT U, CLAMP_TO_EDGE V
    ]
    images, textures, materials = [], [], {}
    for s in use_sheets:
        prefix = sheet_prefix(s)
        texs = sheet_tex(s)
        emb = embedded_images.get(s) if isinstance(embedded_images, dict) and s in embedded_images else (
            embedded_images if isinstance(embedded_images, dict) and s == "arch_trim" and "albedo" in embedded_images else None
        )
        base_tex = len(textures)
        for k in ("albedo", "orm", "normal"):
            src_idx = len(images)
            if emb and k in emb:
                images.append({"data": emb[k], "mimeType": "image/webp", "name": f"{prefix}_{k}"})
            else:
                images.append({"uri": f"{tex_prefix}{texs[k]}", "mimeType": "image/webp", "name": f"{prefix}_{k}"})
            textures.append({"sampler": 0, "source": src_idx, "name": f"{prefix}_{k}"})
        t_alb, t_orm, t_nrm = base_tex, base_tex + 1, base_tex + 2
        materials[prefix] = {
            "name": prefix,
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": t_alb},
                "metallicRoughnessTexture": {"index": t_orm},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": t_nrm, "scale": 1.0},
            "occlusionTexture": {"index": t_orm, "strength": 1.0},
        }
        materials[f"{prefix}_cutout"] = {
            "name": f"{prefix}_cutout",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": t_alb},
                "metallicRoughnessTexture": {"index": t_orm},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": t_nrm, "scale": 1.0},
            "occlusionTexture": {"index": t_orm, "strength": 1.0},
            "alphaMode": "MASK",
            "alphaCutoff": 0.45,
            "doubleSided": True,
        }
    return {"samplers": samplers, "images": images, "textures": textures, "materials": materials}


def material_sheet(mat_name):
    """Return the canonical sheet key for a trim material name, or None for non-trim materials."""
    for s in ALL_SHEETS:
        p = sheet_prefix(s)
        if mat_name in (p, f"{p}_cutout"):
            return s
    return None


# -----------------------------------------------------------------------------------------------------------
# Procedural PBR Trim Sheet Generators (numpy + Pillow, run directly)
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


def _normal_from_height(h, strength, fine=None, fine_strength=0.0):
    """Height field (row 0 = top) -> OpenGL +Y-up tangent-space normal map in 0..1."""
    import numpy as np
    if fine is not None and fine_strength:
        h = h + fine * fine_strength
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 0.5 * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


# --- Legacy arch_trim band generators ----------------------------------------------------------------------

def _gen_plaster(rng, h, w):
    import numpy as np
    blotch = _noise_x_tileable(rng, h, w, 12, 12)
    grain = _noise_x_tileable(rng, h, w, 140, 60, 1.2)
    pore = _noise_x_tileable(rng, h, w, 260, 110, 0.9)
    streak_col = _blur(rng.standard_normal((1, w)), 2) * np.clip(_noise_x_tileable(rng, h, w, 8, 2) + 0.2, 0, 1)
    y_norm = np.linspace(0, 1, h)[:, None]
    damp_foot = np.exp(-((1.0 - y_norm) * 4.5) ** 2) * 0.11
    moss_foot = np.clip(_noise_x_tileable(rng, h, w, 18, 8) - 0.18, 0, 1) * damp_foot * 1.4
    lum = 0.90 + blotch * 0.06 + grain * 0.03 + pore * 0.015 - np.clip(streak_col, 0, 1) * 0.065 - damp_foot
    alb = np.stack([lum * (1.0 - moss_foot * 0.45), lum * (0.99 - moss_foot * 0.12), lum * (0.97 - moss_foot * 0.55)], -1)
    height = blotch * 0.28 + grain * 0.18 + pore * 0.10 - np.clip(streak_col, 0, 1) * 0.22
    ao = np.clip(0.95 + blotch * 0.05 - damp_foot * 0.95 - moss_foot * 0.25, 0.64, 1.0)
    rough = np.clip(0.86 - blotch * 0.04 + damp_foot * 0.5 + pore * 0.04, 0.74, 0.97)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 3.6), ao, rough, metal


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
    micro = _noise_x_tileable(rng, h, w, 220, 100, 0.9) * 0.06
    height = np.where(mortar, -0.50, bevel * 0.38 + grain * 0.10 + micro)
    ao = np.where(mortar, 0.50, 0.74 + bevel * 0.26)
    rough = np.where(mortar, 0.96, np.clip(0.88 - bevel * 0.05 + grain * 0.05, 0.78, 0.97))
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 5.2), ao, rough, metal


def _gen_stone(rng, h, w):
    import numpy as np
    corn_h = 90
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    grain = _noise_x_tileable(rng, h, w, 120, 45, 1.1)
    blotch = _noise_x_tileable(rng, h, w, 10, 5)
    yc = np.clip(yy / corn_h, 0, 1)
    profile = (
        np.where(yc < 0.20, 0.75, 0.0)
        + np.where((yc >= 0.20) & (yc < 0.42), 0.60 - 0.35 * np.sin((yc - 0.20) / 0.22 * np.pi), 0.0)
        + np.where((yc >= 0.42) & (yc < 0.65), 0.45, 0.0)
        + np.where((yc >= 0.65) & (yc < 0.85), 0.25, 0.0)
        + np.where(yc >= 0.85, 0.10, 0.0)
    )
    dentil = ((yc >= 0.44) & (yc < 0.62)) & (((xx % 64) < 34))
    profile = np.where(dentil, profile + 0.18, profile)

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
    ao = np.where(is_corn, np.clip(0.66 + profile * 0.34, 0.56, 1.0), np.where(joint, 0.48, 0.76 + bevel * 0.24))
    rough = np.where(is_corn, 0.80, np.where(joint, 0.94, 0.88)) + grain * 0.05
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 4.8), ao, np.clip(rough, 0.65, 0.97), metal


def _gen_ton(rng, h, w, waves=16.0):
    import numpy as np
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    phase = (xx / w) * waves * 2 * np.pi
    rib = 0.5 + 0.5 * np.tanh(1.6 * np.sin(phase)) / np.tanh(1.6)
    fine = _noise_x_tileable(rng, h, w, 64, 24, 1.0) * 0.02
    lap_y = np.abs(yy - h * 0.5) < 2.5
    lum = 0.82 + (rib - 0.5) * 0.14 + fine - lap_y * 0.12
    alb = np.stack([lum * 0.98, lum * 0.99, lum * 1.01], -1)
    height = rib * 0.85 - lap_y * 0.15 + fine * 0.5
    ao = np.clip(0.68 + rib * 0.32 - lap_y * 0.15, 0.55, 1.0)
    rough = np.clip(0.36 + (1.0 - rib) * 0.08 + fine * 1.2, 0.25, 0.55)
    metal = np.full((h, w), 0.72)
    return alb, _normal_from_height(height, 5.5), ao, rough, metal


def _gen_ngoi(rng, h, w, rows=4, per=8, moss_amt=0.18, neutral=False):
    import numpy as np
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    rh, tw = h / rows, w / per
    row = (yy // rh).astype(int)
    xs = (xx + (row % 2) * tw * 0.5) % w
    col = (xs // tw).astype(int) % per
    u = (xs % tw) / tw * 2 - 1
    t = (yy % rh) / rh
    edge = 1.0 - 0.26 * (u ** 2)
    under = t > edge
    height = np.where(under, (t - edge) * 0.45, t * 0.75 + 0.28 * (1 - u ** 2))
    tint = rng.normal(0, 0.055, (rows, per))[row, col]
    grain = _noise_x_tileable(rng, h, w, 90, 35, 1.3)
    lichen = np.clip(_noise_x_tileable(rng, h, w, 12, 6) - 0.30, 0, 1) * moss_amt
    shade = np.where(under, 0.24 * np.clip(1.0 - (t - edge) / 0.28, 0, 1), 0.0)
    joint = np.exp(-((np.abs(u) - 1.0) * tw / 2.2) ** 2) * (~under)
    base = np.array([0.84, 0.78, 0.74]) if neutral else np.array([0.70, 0.32, 0.20])
    alb = base * (1.0 + tint[..., None] + grain[..., None] * 0.08 + t[..., None] * 0.08 - shade[..., None] - joint[..., None] * 0.18)
    alb = alb * (1.0 - lichen[..., None] * np.array([0.35, 0.10, 0.45]))
    ao = np.clip(0.86 - shade * 1.5 - joint * 0.28 + t * 0.12, 0.38, 1.0)
    rough = np.clip(0.76 + lichen * 0.20 + grain * 0.06, 0.62, 0.95)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height + grain * 0.06, 5.2), ao, rough, metal


def _gen_shutter(rng, h, w, leaves=2, slats=12.0, tint_rgb=(1.0, 0.97, 0.91)):
    import numpy as np
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    leaf_w = w / float(leaves)
    lx = (xx % leaf_w) / leaf_w
    ly = yy / h
    frame = (lx < 0.11) | (lx > 0.89) | (ly < 0.10) | (ly > 0.90) | (np.abs(lx - 0.5) < 0.04)
    slat_t = ((ly - 0.10) / 0.80 * slats) % 1.0
    slat_h = np.where(frame, 0.55, 0.20 + 0.55 * (1.0 - slat_t))
    slat_gap = (~frame) & (slat_t < 0.18)
    wood_grain = np.sin((yy * 0.25 + _noise_x_tileable(rng, h, w, 14, 6) * 5.0)) * 0.03
    lum = np.where(frame, 0.80, np.where(slat_gap, 0.42, 0.72 + (1.0 - slat_t) * 0.14)) + wood_grain
    alb = np.stack([lum * tint_rgb[0], lum * tint_rgb[1], lum * tint_rgb[2]], -1)
    ao = np.where(frame, 0.92, np.where(slat_gap, 0.40, 0.65 + 0.35 * (1.0 - slat_t)))
    rough = np.where(frame, 0.68, 0.74) + np.abs(wood_grain) * 0.5
    metal = np.zeros((h, w))
    return alb, _normal_from_height(slat_h, 5.0), ao, rough, metal


def _gen_glass(rng, h, w, bays=1, frame_rgb=(0.78, 0.77, 0.74), frame_metal=0.70):
    import numpy as np
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    u = ((xx / w) * bays) % 1.0
    v = yy / h
    outer = (u < 0.055) | (u > 0.945) | (v < 0.06) | (v > 0.94)
    mullion = (np.abs(u - 0.5) < 0.032) | (np.abs(v - 0.52) < 0.035)
    sub_mull = (np.abs(u - 0.27) < 0.014) | (np.abs(u - 0.73) < 0.014)
    is_frame = outer | mullion | sub_mull
    sky_grad = 0.18 + 0.14 * (1.0 - v) + 0.04 * np.sin((u * 3.0 + v * 2.0) * np.pi)
    noise = _noise_x_tileable(rng, h, w, 16, 8) * 0.025
    glass_rgb = np.stack([0.16 + sky_grad * 0.35 + noise, 0.25 + sky_grad * 0.50 + noise, 0.33 + sky_grad * 0.62 + noise], -1)
    f_rgb = np.array(frame_rgb) + noise[..., None]
    alb = np.where(is_frame[..., None], f_rgb, glass_rgb)
    height = np.where(outer, 0.75, np.where(mullion, 0.55, np.where(sub_mull, 0.35, 0.0)))
    ao = np.where(is_frame, 0.92, 0.78 + 0.18 * (1.0 - np.exp(-np.minimum(np.abs(u - 0.5), np.abs(v - 0.52)) * 24.0)))
    rough = np.where(is_frame, 0.42, 0.08)
    metal = np.where(is_frame, frame_metal, 0.15)
    return alb, _normal_from_height(height, 4.0), ao, rough, metal


def _gen_grille(rng, h, w):
    import numpy as np
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    u = xx / w
    v = yy / h
    bar_h = 24.0 / h
    top_bar = v < bar_h
    rails = (np.abs(v - 0.18) < 0.032) | (np.abs(v - 0.88) < 0.038) | (np.abs(v - 0.53) < 0.018)
    cell_u = (u * 16.0) % 1.0
    balusters = (cell_u < 0.14) | (cell_u > 0.86)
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
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    u = xx / w
    v = yy / h
    side_ch = (u < 0.04) | (u > 0.96)
    bot_bar = v > 0.90
    slat_n = 18.0
    st = (v / 0.90 * slat_n) % 1.0
    slat_prof = np.sin(st * np.pi) * 0.65
    slat_seam = st < 0.14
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


# --- Wave 1: 4 x 2048x2048 Vietnamese Architecture PBR Trim Sheet Generators -------------------------------

def _gen_ngoi_am_duong(rng, h, w):
    import numpy as np
    # Ngói âm dương (yin-yang cylindrical tiles): alternating wide concave troughs + narrow convex ridge caps + drip eaves
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    per = 16
    tw = w / per
    u = ((xx % tw) / tw) * 2.0 - 1.0  # -1..1 per tile pair
    v = yy / h
    rows = 4
    rh = h / rows
    t = (yy % rh) / rh
    row = (yy // rh).astype(int)
    col = ((xx // tw).astype(int)) % per
    # Convex ridge cap covers |u| < 0.34, concave valley fills rest
    is_cap = np.abs(u) < 0.34
    cap_arch = np.sqrt(np.clip(1.0 - (u / 0.34) ** 2, 0, 1)) * 0.85
    valley_arch = 0.25 * (np.clip((np.abs(u) - 0.34) / 0.66, 0, 1) ** 1.4)
    eave_lip = (row == rows - 1) & (t > 0.72)
    eave_disc = eave_lip & is_cap & (((u / 0.32) ** 2 + ((t - 0.86) / 0.13) ** 2) < 1.0)
    step_drop = (t < 0.12)
    height = np.where(is_cap, 0.35 + cap_arch * 0.65, valley_arch) + t * 0.22 - step_drop * 0.22
    height = np.where(eave_disc, 0.95, height)
    grain = _noise_x_tileable(rng, h, w, 120, 40, 1.3)
    tint = rng.normal(0, 0.045, (rows, per))[row, col]
    moss = np.clip(_noise_x_tileable(rng, h, w, 14, 6) - 0.28, 0, 1) * np.where(is_cap, 0.12, 0.32)
    base = np.array([0.80, 0.73, 0.68])  # subtle warm mineral clay-neutral so vertex color / MAT tints cleanly
    alb = base * (1.0 + tint[..., None] + grain[..., None] * 0.08 - step_drop[..., None] * 0.18 + is_cap[..., None] * 0.06)
    alb = alb * (1.0 - moss[..., None] * np.array([0.35, 0.12, 0.42]))
    alb = np.where(eave_disc[..., None], alb * np.array([1.08, 1.02, 0.88]), alb)
    ao = np.clip(0.84 + is_cap * 0.12 - step_drop * 0.32 - moss * 0.20, 0.38, 1.0)
    rough = np.clip(0.66 + moss * 0.25 + grain * 0.06 - eave_disc * 0.12, 0.45, 0.94)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height + grain * 0.04, 5.2), ao, rough, metal


def _gen_wood_planks(rng, h, w, planks=6, dark=False, pegged=True):
    import numpy as np
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    ph = h / planks
    row = np.clip((yy // ph).astype(int), 0, planks - 1)
    v = (yy % ph) / ph
    plank_seam = (v < 0.05) | (v > 0.95)
    # Periodic horizontal timber grain with knot ripples
    warp = _noise_x_tileable(rng, h, w, 16, 8, 1.6) * 3.8
    fine_grain = np.sin((v * 26.0 + warp + row * 1.7) * np.pi) * 0.5 + 0.5
    micro = _noise_x_tileable(rng, h, w, 180, 32, 1.1)
    # Butt joints staggered per plank row + wooden dowel pegs
    joint_x = ((row * 373 + 180) % w)
    dx_j = np.minimum(np.abs(xx - joint_x), w - np.abs(xx - joint_x))
    v_joint = dx_j < 2.2
    seam = plank_seam | v_joint
    pegs = np.zeros((h, w), dtype=bool)
    if pegged:
        for px_off in (-14, 14):
            dpx = np.minimum(np.abs(xx - (joint_x + px_off) % w), w - np.abs(xx - (joint_x + px_off) % w))
            pegs |= (dpx ** 2 + ((v - 0.25) * ph) ** 2 < 14.0) | (dpx ** 2 + ((v - 0.75) * ph) ** 2 < 14.0)
    ptint = rng.normal(0, 0.045, (planks,))[row]
    base = np.array([0.66, 0.52, 0.42]) if dark else np.array([0.82, 0.71, 0.58])
    lum_mod = 1.0 + ptint + (fine_grain - 0.5) * 0.14 + micro * 0.06 - seam * 0.34 - pegs * 0.16
    alb = base * lum_mod[..., None]
    height = (fine_grain * 0.18 + micro * 0.08) * (~seam) - seam * 0.45 + pegs * 0.10
    ao = np.where(seam, 0.42, np.clip(0.85 + fine_grain * 0.14 - pegs * 0.18, 0.50, 1.0))
    rough = np.clip((0.52 if dark else 0.74) + (1.0 - fine_grain) * 0.12 + seam * 0.24, 0.42, 0.95)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 4.8), ao, rough, metal


def _gen_da_ong(rng, h, w):
    import numpy as np
    # Đá ong (laterite): 4 courses x 8 blocks with dense honeycomb vesicular pockmarks
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    rows, cols = 4, 8
    rh, cw = h / rows, w / cols
    row = (yy // rh).astype(int)
    xs = (xx + (row % 2) * cw * 0.5) % w
    col = (xs // cw).astype(int) % cols
    u, v = (xs % cw) / cw, (yy % rh) / rh
    d = np.minimum(np.minimum(u, 1 - u) * cw, np.minimum(v, 1 - v) * rh)
    mortar = d < 3.8
    bevel = np.clip((d - 3.0) / 5.0, 0, 1)
    # Multi-scale vesicular pits characteristic of Sơn Tây laterite
    pits1 = np.clip((_noise_x_tileable(rng, h, w, 64, 18, 1.1) - 0.18) * 3.2, 0, 1)
    pits2 = np.clip((_noise_x_tileable(rng, h, w, 140, 36, 0.9) - 0.25) * 3.0, 0, 1)
    pits = np.clip(pits1 * 0.7 + pits2 * 0.5, 0, 1) * (~mortar)
    btint = rng.normal(0, 0.055, (rows, cols))[row, col]
    stone_col = np.array([0.78, 0.56, 0.42]) * (1.0 + btint[..., None] - pits[..., None] * 0.34)
    mortar_col = np.array([0.76, 0.72, 0.65]) + _noise_x_tileable(rng, h, w, 100, 30) [..., None] * 0.04
    alb = np.where(mortar[..., None], mortar_col, stone_col)
    height = np.where(mortar, -0.45, bevel * 0.35 - pits * 0.55)
    ao = np.where(mortar, 0.58, np.clip(0.88 + bevel * 0.12 - pits * 0.42, 0.32, 1.0))
    rough = np.clip(0.88 + pits * 0.09 + mortar * 0.06, 0.75, 0.98)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 5.2), ao, rough, metal


def _gen_gach_bat_trang(rng, h, w):
    import numpy as np
    # Gạch Bát Tràng: 4 x 16 square clay pavers, chamfered edges, salt bloom & mossy grout
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    rows, cols = 4, 16
    rh, cw = h / rows, w / cols
    row = (yy // rh).astype(int)
    col = (xx // cw).astype(int) % cols
    u, v = (xx % cw) / cw, (yy % rh) / rh
    d = np.minimum(np.minimum(u, 1 - u) * cw, np.minimum(v, 1 - v) * rh)
    mortar = d < 3.0
    bevel = np.clip((d - 2.4) / 5.5, 0, 1)
    tint = rng.normal(0, 0.05, (rows, cols))[row, col]
    grain = _noise_x_tileable(rng, h, w, 120, 40, 1.2)
    moss = np.clip(_noise_x_tileable(rng, h, w, 14, 5) - 0.35, 0, 1) * (0.25 + 0.75 * mortar)
    tile_col = np.array([0.82, 0.55, 0.42]) * (1.0 + tint[..., None] + grain[..., None] * 0.08)
    mortar_col = np.array([0.70, 0.67, 0.60])
    alb = np.where(mortar[..., None], mortar_col, tile_col) * (1.0 - moss[..., None] * np.array([0.38, 0.12, 0.42]))
    height = np.where(mortar, -0.42, bevel * 0.38 + grain * 0.05)
    ao = np.where(mortar, 0.55, 0.76 + bevel * 0.24 - moss * 0.15)
    rough = np.clip(0.80 + mortar * 0.14 + moss * 0.12 + grain * 0.04, 0.62, 0.96)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 4.5), ao, rough, metal


def _gen_son_thep_vang(rng, h, w):
    import numpy as np
    # Upper half (y < h/2): Sơn son thếp vàng (crimson lacquer + gold-leaf cloud/key-fret trim)
    # Lower half (y >= h/2): Bệ đá chạm (carved grey granite plinth with lotus petals & ashlar blocks)
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    half_h = h * 0.5
    is_top = yy < half_h
    yf = np.clip(yy / half_h, 0, 1)
    # Gold key-fret / border rails on crimson lacquer
    gold_rail = (np.abs(yf - 0.14) < 0.045) | (np.abs(yf - 0.86) < 0.045)
    fx = (xx % 128.0) / 128.0
    fy = np.clip((yf - 0.22) / 0.56, 0, 1)
    in_mid = (yf >= 0.22) & (yf <= 0.78)
    # Traditional Vietnamese key-fret meander (hồi văn chữ T / chữ vạn)
    fret = in_mid & (
        ((fy < 0.20) & (fx > 0.12) & (fx < 0.88))
        | ((fy > 0.80) & (fx > 0.12) & (fx < 0.88))
        | ((np.abs(fx - 0.15) < 0.08) & (fy >= 0.18) & (fy <= 0.82))
        | ((np.abs(fx - 0.85) < 0.08) & (fy >= 0.18) & (fy <= 0.55))
        | ((np.abs(fy - 0.50) < 0.10) & (fx > 0.38) & (fx < 0.88))
        | ((np.abs(fx - 0.42) < 0.08) & (fy >= 0.48) & (fy <= 0.65))
    )
    is_gold = gold_rail | fret
    fine = _noise_x_tileable(rng, h, w, 120, 40, 1.2) * 0.04
    lacquer_rgb = np.array([0.68, 0.16, 0.12]) + fine[..., None] * 0.5
    gold_rgb = np.array([0.88, 0.70, 0.24]) + fine[..., None] * 0.8

    # Lower half: carved stone plinth (lotus band + ashlar base)
    yp = np.maximum(0, yy - half_h) / half_h
    lotus_band = yp < 0.36
    lu = ((xx % 64.0) / 64.0) * 2.0 - 1.0
    lotus_arch = np.clip(1.0 - (lu ** 2) * 0.85 - np.abs(yp / 0.36 - 0.5) * 0.5, 0, 1)
    ashlar_row = ((yp - 0.36) / 0.64 * 2.0).astype(int)
    au = ((xx + ashlar_row * 64.0) % 256.0) / 256.0
    av = ((yp - 0.36) / 0.64 * 2.0) % 1.0
    ad = np.minimum(np.minimum(au, 1 - au) * 256.0, np.minimum(av, 1 - av) * (half_h * 0.32))
    stone_joint = (~lotus_band) & (ad < 3.0)
    stone_lum = np.where(lotus_band, 0.74 + lotus_arch * 0.16, np.where(stone_joint, 0.50, 0.76)) + fine
    stone_rgb = np.stack([stone_lum * 0.98, stone_lum * 0.97, stone_lum * 0.94], -1)

    top_rgb = np.where(is_gold[..., None], gold_rgb, lacquer_rgb)
    alb = np.where(is_top[..., None], top_rgb, stone_rgb)
    height = np.where(is_top, np.where(is_gold, 0.75, 0.15) + fine, np.where(lotus_band, lotus_arch * 0.55, np.where(stone_joint, -0.4, 0.25)) + fine)
    ao = np.where(is_top, np.where(is_gold, 0.95, 0.76), np.where(stone_joint, 0.48, 0.80 + lotus_arch * 0.18))
    rough = np.where(is_top, np.where(is_gold, 0.22, 0.20), np.where(stone_joint, 0.94, 0.86))
    metal = np.where(is_top & is_gold, 0.92, 0.0)
    return alb, _normal_from_height(height, 5.2), ao, np.clip(rough, 0.16, 0.97), metal


def _gen_cua_buc_ban(rng, h, w):
    import numpy as np
    # Cửa bức bàn: 4 wooden door panels across width.
    # Upper half (y < h/2): traditional carved geometric lattice (con tiện / chữ Thọ) with alpha=0 open gaps.
    # Lower half (y >= h/2): solid carved timber panels (alpha=1).
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    leaves = 4
    lw = w / leaves
    lx = (xx % lw) / lw
    ly = yy / h
    stile = (lx < 0.10) | (lx > 0.90) | (ly < 0.06) | (ly > 0.94) | (np.abs(ly - 0.50) < 0.045)
    # Upper lattice (0.06 <= ly <= 0.455)
    in_upper = (ly > 0.06) & (ly < 0.455) & (lx > 0.10) & (lx < 0.90)
    ux = (lx - 0.10) / 0.80
    uy = (ly - 0.06) / 0.395
    lat_bars = in_upper & (
        (np.abs((ux * 4.0) % 1.0 - 0.5) < 0.13)
        | (np.abs((uy * 3.0) % 1.0 - 0.5) < 0.13)
        | (np.abs(ux - 0.5) < 0.09)
        | (np.abs(uy - 0.5) < 0.09)
    )
    # Lower recessed carved wood panel (ly > 0.545)
    in_lower = (ly > 0.545) & (ly < 0.94) & (lx > 0.10) & (lx < 0.90)
    px = (lx - 0.10) / 0.80
    py = (ly - 0.545) / 0.395
    bevel_panel = in_lower & (px > 0.12) & (px < 0.88) & (py > 0.12) & (py < 0.88)
    solid = stile | lat_bars | (ly >= 0.455)
    grain = np.sin((yy * 0.22 + _noise_x_tileable(rng, h, w, 18, 6) * 4.5)) * 0.035
    lum = np.where(stile, 0.78, np.where(lat_bars, 0.82, np.where(bevel_panel, 0.84, 0.62))) + grain
    alb = np.stack([lum * 0.78, lum * 0.54, lum * 0.36], -1)
    height = np.where(stile | lat_bars, 0.75, np.where(bevel_panel, 0.55, 0.20))
    ao = np.where(solid, np.where(in_lower & (~bevel_panel), 0.65, 0.90), 0.45)
    rough = np.full((h, w), 0.68) + np.abs(grain) * 0.4
    metal = np.zeros((h, w))
    alpha = np.where(solid, 1.0, 0.0)
    return alb, _normal_from_height(height, 4.5), ao, np.clip(rough, 0.5, 0.9), metal, alpha


def _gen_gach_bong(rng, h, w):
    import numpy as np
    # Gạch bông Đông Dương: 8x2 encaustic cement tiles with geometric quatrefoil/star pattern
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    cols, rows = 8, 2
    cw, rh = w / cols, h / rows
    u = np.abs(((xx % cw) / cw) * 2.0 - 1.0)
    v = np.abs(((yy % rh) / rh) * 2.0 - 1.0)
    grout = (u > 0.96) | (v > 0.96)
    r = np.hypot(u, v)
    star = np.abs(u - v) < 0.18
    ring = (r > 0.42) & (r < 0.60)
    corner = (u > 0.68) & (v > 0.68)
    center = r < 0.24
    c_cream = np.array([0.88, 0.84, 0.76])
    c_terra = np.array([0.66, 0.34, 0.24])
    c_sage = np.array([0.34, 0.50, 0.42])
    c_dark = np.array([0.28, 0.30, 0.32])
    alb = np.where(center[..., None], c_terra, np.where(ring[..., None], c_dark, np.where(star[..., None], c_sage, np.where(corner[..., None], c_terra, c_cream))))
    grain = _noise_x_tileable(rng, h, w, 120, 40, 1.2) * 0.03
    alb = np.where(grout[..., None], np.array([0.62, 0.60, 0.56]), alb + grain[..., None])
    height = np.where(grout, -0.40, 0.18 + grain * 0.45)
    ao = np.where(grout, 0.52, 0.92 + grain * 0.5)
    rough = np.where(grout, 0.90, 0.38 + np.abs(grain) * 1.4)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 3.6), ao, np.clip(rough, 0.30, 0.96), metal


def _gen_lan_can_sat(rng, h, w):
    import numpy as np
    # Ornate French-Indochine wrought-iron balcony railing with top handrail + S-scrolls + rings (alpha=0 open gaps)
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    u = xx / w
    v = yy / h
    top_bar = v < (28.0 / h)
    rails = (np.abs(v - 0.18) < 0.032) | (np.abs(v - 0.89) < 0.038)
    cell_u = (u * 16.0) % 1.0
    balusters = (cell_u < 0.12) | (cell_u > 0.88)
    # Concentric ring & vertical scroll inside each bay (v in 0.20..0.86)
    bu = (u * 16.0) % 1.0 - 0.5
    bv = (v - 0.53) / 0.30
    br = np.hypot(bu * 1.1, bv)
    ring = (v > 0.20) & (v < 0.86) & (np.abs(br - 0.44) < 0.10)
    scroll = (v > 0.20) & (v < 0.86) & (np.abs(bu - 0.22 * np.sin(bv * np.pi * 1.5)) < 0.085)
    solid = top_bar | rails | balusters | ring | scroll
    fine = _noise_x_tileable(rng, h, w, 64, 16) * 0.03
    alb = np.stack([0.22 + fine, 0.24 + fine, 0.25 + fine], -1)
    height = np.where(top_bar, 0.85, np.where(rails, 0.72, np.where(balusters | ring | scroll, 0.55, 0.0)))
    ao = np.where(solid, 0.88, 0.45)
    rough = np.full((h, w), 0.45) + np.abs(fine)
    metal = np.full((h, w), 0.85)
    alpha = np.where(solid, 1.0, 0.0)
    return alb, _normal_from_height(height, 4.8), ao, np.clip(rough, 0.3, 0.7), metal, alpha


def _gen_bong_gio(rng, h, w, modern=False):
    import numpy as np
    # Perforated cement ventilation blocks (bông gió), 8x1 blocks across 2048x256 with alpha=0 open apertures
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    cols = 8
    cw = w / cols
    u = ((xx % cw) / cw) * 2.0 - 1.0  # -1..1
    v = (yy / h) * 2.0 - 1.0
    frame = (np.abs(u) > 0.82) | (np.abs(v) > 0.82)
    if modern:
        # Geometric diagonal louvre / circle cutout
        r = np.hypot(u, v)
        solid = frame | (np.abs(u + v) < 0.18) | (np.abs(u - v) < 0.18) | ((r > 0.42) & (r < 0.56))
    else:
        # Classic quatrefoil & diamond breeze block
        d1 = np.abs(u) + np.abs(v)
        c_ring = (np.hypot(u, v) > 0.46) & (np.hypot(u, v) < 0.64)
        solid = frame | (np.abs(u) < 0.13) | (np.abs(v) < 0.13) | c_ring | (np.abs(d1 - 0.88) < 0.14)
    grain = _noise_x_tileable(rng, h, w, 120, 32, 1.2) * 0.04
    lum = 0.84 + grain - (~frame) * 0.04
    alb = np.stack([lum * 0.99, lum * 0.98, lum * 0.95], -1)
    height = np.where(frame, 0.75, np.where(solid, 0.58, 0.0))
    ao = np.where(solid, np.where(frame, 0.92, 0.80), 0.45)
    rough = np.full((h, w), 0.84) + grain * 0.4
    metal = np.zeros((h, w))
    alpha = np.where(solid, 1.0, 0.0)
    return alb, _normal_from_height(height, 4.5), ao, np.clip(rough, 0.65, 0.96), metal, alpha


def _gen_granite(rng, h, w):
    import numpy as np
    # Polished facade granite / ceramic cladding slabs: 8x2 grid, tight joints, crystalline mineral flecks
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    cols, rows = 8, 2
    cw, rh = w / cols, h / rows
    row = (yy // rh).astype(int)
    col = (xx // cw).astype(int) % cols
    u, v = (xx % cw) / cw, (yy % rh) / rh
    d = np.minimum(np.minimum(u, 1 - u) * cw, np.minimum(v, 1 - v) * rh)
    joint = d < 2.2
    bevel = np.clip((d - 1.8) / 3.0, 0, 1)
    speck = _noise_x_tileable(rng, h, w, 260, 72, 0.65)
    vein = _noise_x_tileable(rng, h, w, 14, 6, 1.8)
    btint = rng.normal(0, 0.035, (rows, cols))[row, col]
    lum = np.where(joint, 0.34, 0.78 + btint + speck * 0.14 + vein * 0.06)
    alb = np.stack([lum * 0.98, lum * 0.98, lum * 1.00], -1)
    height = np.where(joint, -0.40, bevel * 0.28 + speck * 0.03)
    ao = np.where(joint, 0.48, 0.90 + bevel * 0.10)
    rough = np.where(joint, 0.86, np.clip(0.18 + np.abs(speck) * 0.08, 0.14, 0.40))
    metal = np.where(joint, 0.0, 0.08)
    return alb, _normal_from_height(height, 3.5), ao, rough, metal


def _gen_son_ngoai_that(rng, h, w):
    import numpy as np
    # Modern matte acrylic exterior wall paint with clean horizontal architectural reveal lines
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    fine = _noise_x_tileable(rng, h, w, 180, 64, 1.0) * 0.022
    blot = _noise_x_tileable(rng, h, w, 12, 6, 1.8) * 0.028
    groove = (np.abs((yy % 64.0) - 32.0) < 1.8)
    lum = 0.91 + fine + blot - groove * 0.14
    alb = np.stack([lum, lum * 0.995, lum * 0.985], -1)
    height = fine * 0.5 + blot * 0.3 - groove * 0.38
    ao = np.where(groove, 0.68, 0.96 + blot * 0.2)
    rough = np.where(groove, 0.86, np.clip(0.78 + fine * 0.5, 0.68, 0.88))
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 2.8), ao, rough, metal


def _gen_inox(rng, h, w):
    import numpy as np
    # Brushed stainless steel (bồn nước inox) with horizontal stiffening ribs & vertical weld seams
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    v = yy / h
    rib = np.exp(-(((v * 6.0) % 1.0 - 0.5) / 0.16) ** 2) * 0.75
    weld = (np.abs((xx % 512.0) - 256.0) < 2.2)
    brush = _blur(rng.standard_normal((h, 1)), 1) * 0.03 + _noise_x_tileable(rng, h, w, 22, 120, 1.0) * 0.025
    lum = 0.82 + rib * 0.10 + brush - weld * 0.16
    alb = np.stack([lum * 0.97, lum * 0.99, lum * 1.02], -1)
    height = rib * 0.75 + brush * 0.2 - weld * 0.15
    ao = np.clip(0.84 + rib * 0.16 - weld * 0.26, 0.55, 1.0)
    rough = np.clip(0.16 + (1.0 - rib) * 0.05 + weld * 0.30 + np.abs(brush) * 0.6, 0.12, 0.62)
    metal = np.where(weld, 0.78, 0.95)
    return alb, _normal_from_height(height, 5.0), ao, rough, metal


def _gen_chuong_cop(rng, h, w):
    import numpy as np
    # Welded box-steel balcony safety cage (chuồng cọp) with top rail + grid (alpha=0 open gaps)
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    u = xx / w
    v = yy / h
    top_bar = v < (28.0 / h)
    rails = (np.abs(v - 0.18) < 0.028) | (np.abs(v - 0.53) < 0.022) | (np.abs(v - 0.88) < 0.034)
    cell_u = (u * 24.0) % 1.0
    bars = (cell_u < 0.16) | (cell_u > 0.84)
    solid = top_bar | rails | bars
    fine = _noise_x_tileable(rng, h, w, 64, 16) * 0.03
    alb = np.stack([0.62 + fine, 0.64 + fine, 0.66 + fine], -1)
    height = np.where(top_bar, 0.85, np.where(rails, 0.72, np.where(bars, 0.55, 0.0)))
    ao = np.where(solid, 0.90, 0.45)
    rough = np.full((h, w), 0.42) + np.abs(fine)
    metal = np.full((h, w), 0.85)
    alpha = np.where(solid, 1.0, 0.0)
    return alb, _normal_from_height(height, 4.5), ao, np.clip(rough, 0.3, 0.7), metal, alpha


def _gen_gach_cham(rng, h, w):
    import numpy as np
    # Gạch nung Chăm: 10 rows x 8 bricks, razor-thin mortarless joints, warm terracotta fired clay + carving relief
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    rows, cols = 10, 8
    rh, cw = h / rows, w / cols
    row = (yy // rh).astype(int)
    xs = (xx + (row % 2) * cw * 0.5) % w
    col = (xs // cw).astype(int) % cols
    u, v = (xs % cw) / cw, (yy % rh) / rh
    d = np.minimum(np.minimum(u, 1 - u) * cw, np.minimum(v, 1 - v) * rh)
    joint = d < 1.3  # Chăm bricks are famously dry-fitted with minimal mortar
    bevel = np.clip((d - 1.0) / 3.2, 0, 1)
    tint = rng.normal(0, 0.055, (rows, cols))[row, col]
    grain = _noise_x_tileable(rng, h, w, 140, 48, 1.2)
    lichen = np.clip(_noise_x_tileable(rng, h, w, 10, 5) - 0.35, 0, 1) * 0.22
    brick_col = np.array([0.78, 0.44, 0.30]) * (1.0 + tint[..., None] + grain[..., None] * 0.09)
    alb = np.where(joint[..., None], brick_col * 0.52, brick_col) * (1.0 - lichen[..., None] * np.array([0.30, 0.15, 0.38]))
    height = np.where(joint, -0.35, bevel * 0.30 + grain * 0.08)
    ao = np.where(joint, 0.52, 0.80 + bevel * 0.20 - lichen * 0.15)
    rough = np.clip(0.88 + lichen * 0.08 + grain * 0.04, 0.74, 0.97)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 4.6), ao, rough, metal


def _gen_sa_thach_cham(rng, h, w):
    import numpy as np
    # Carved Chăm sandstone relief: upper lotus/kudu frieze + lower ashlar sandstone courses
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    frieze_h = h * 0.45
    is_frieze = yy < frieze_h
    fy = np.clip(yy / frieze_h, 0, 1)
    fx = ((xx % 128.0) / 128.0) * 2.0 - 1.0
    arch_carve = np.clip(1.0 - (fx ** 2) * 0.9 - np.abs(fy - 0.55) * 0.7, 0, 1)
    rim_bar = (fy < 0.14) | (fy > 0.86)
    grain = _noise_x_tileable(rng, h, w, 140, 45, 1.1)
    blot = _noise_x_tileable(rng, h, w, 12, 6, 1.5)
    # Lower ashlar sandstone
    yp = np.maximum(0, yy - frieze_h) / (h - frieze_h)
    arow = (yp * 2.0).astype(int)
    au = ((xx + arow * 128.0) % 256.0) / 256.0
    av = (yp * 2.0) % 1.0
    ad = np.minimum(np.minimum(au, 1 - au) * 256.0, np.minimum(av, 1 - av) * (h - frieze_h) * 0.5)
    joint = (~is_frieze) & (ad < 2.8)
    bevel = np.clip(ad / 5.0, 0, 1)
    height = np.where(is_frieze, np.where(rim_bar, 0.70, 0.2 + arch_carve * 0.58), np.where(joint, -0.4, bevel * 0.28)) + grain * 0.07
    lum = np.where(is_frieze, 0.78 + arch_carve * 0.12 + rim_bar * 0.06, np.where(joint, 0.50, 0.80)) + grain * 0.05 + blot * 0.04
    alb = np.stack([lum * 0.96, lum * 0.90, lum * 0.80], -1)
    ao = np.where(joint, 0.55, np.clip(0.76 + arch_carve * 0.20, 0.55, 1.0))
    rough = np.clip(0.86 + grain * 0.05, 0.72, 0.96)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 4.8), ao, rough, metal


def _gen_phu_dieu_khmer(rng, h, w):
    import numpy as np
    # Khmer gilded pediment / Naga scale & flame frieze trim
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    v = yy / h
    # Alternating upper gilded flame motifs (v < 0.5) & lower tiered lotus/naga scales (v >= 0.5)
    top_half = v < 0.5
    u_fl = ((xx % 64.0) / 64.0) * 2.0 - 1.0
    v_fl = np.clip(v / 0.5, 0, 1)
    flame = np.clip(1.0 - np.abs(u_fl) * (1.2 + v_fl) - np.abs(v_fl - 0.6) * 0.6, 0, 1)
    band_bars = (np.abs(v - 0.08) < 0.04) | (np.abs(v - 0.50) < 0.04) | (np.abs(v - 0.92) < 0.04)
    # Naga scale scallops on lower half
    row_s = np.clip(((v - 0.50) / 0.50 * 3.0).astype(int), 0, 2)
    us = (((xx + row_s * 32.0) % 64.0) / 64.0) * 2.0 - 1.0
    vs = ((v - 0.50) / 0.50 * 3.0) % 1.0
    scale_mask = (vs < (1.0 - 0.38 * us ** 2))
    grain = _noise_x_tileable(rng, h, w, 120, 40, 1.2) * 0.03
    gold_hi = np.array([0.92, 0.76, 0.26])
    gold_lo = np.array([0.64, 0.44, 0.14])
    is_hi = band_bars | (top_half & (flame > 0.28)) | ((~top_half) & scale_mask)
    alb = np.where(is_hi[..., None], gold_hi, gold_lo) + grain[..., None]
    height = np.where(band_bars, 0.85, np.where(top_half, flame * 0.75, np.where(scale_mask, 0.45 + vs * 0.35, 0.10)))
    ao = np.where(is_hi, 0.94, 0.56)
    rough = np.where(is_hi, 0.24, 0.52) + np.abs(grain)
    metal = np.where(is_hi, 0.90, 0.38)
    return alb, _normal_from_height(height, 5.4), ao, np.clip(rough, 0.18, 0.85), metal


def _gen_ngoi_khmer(rng, h, w):
    import numpy as np
    # Khmer pointed fish-scale / diamond roof tiles: 6 courses x 16 tiles
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    rows, per = 6, 16
    rh, tw = h / rows, w / per
    row = (yy // rh).astype(int)
    xs = (xx + (row % 2) * tw * 0.5) % w
    col = (xs // tw).astype(int) % per
    u = np.abs((xs % tw) / tw * 2.0 - 1.0)
    t = (yy % rh) / rh
    edge = 1.0 - 0.42 * u
    under = t > edge
    height = np.where(under, (t - edge) * 0.40, t * 0.72 + 0.24 * (1.0 - u))
    tint = rng.normal(0, 0.05, (rows, per))[row, col]
    grain = _noise_x_tileable(rng, h, w, 120, 40, 1.2)
    shade = np.where(under, 0.25 * np.clip(1.0 - (t - edge) / 0.32, 0, 1), 0.0)
    base = np.array([0.80, 0.42, 0.22])
    alb = base * (1.0 + tint[..., None] + grain[..., None] * 0.07 + t[..., None] * 0.08 - shade[..., None])
    ao = np.clip(0.90 - shade * 1.5 + t * 0.10, 0.38, 1.0)
    rough = np.clip(0.40 + shade * 0.35 + grain * 0.06, 0.32, 0.82)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height + grain * 0.04, 5.4), ao, rough, metal


def _gen_tranh_la(rng, h, w):
    import numpy as np
    # Layered thatch / grass roof (tranh lá / cỏ gianh) for nhà rông & highland stilt houses
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    tiers = 4
    th = h / tiers
    tier = (yy // th).astype(int)
    t = (yy % th) / th
    # Dense vertical fiber strands modulated by periodic X noise
    fibers = _noise_x_tileable(rng, h, w, 240, 16, 0.85) * 0.5 + 0.5
    tufts = _noise_x_tileable(rng, h, w, 40, 8, 1.3) * 0.5 + 0.5
    eave_jag = t > (0.86 + (tufts - 0.5) * 0.14)
    under = t < 0.12
    base = np.array([0.72, 0.62, 0.42])
    tint = rng.normal(0, 0.04, (tiers,))[np.clip(tier, 0, tiers - 1)]
    alb = base * (0.88 + tint[..., None] + fibers[..., None] * 0.24 - under[..., None] * 0.22 - eave_jag[..., None] * 0.14)
    height = fibers * 0.55 + t * 0.35 - under * 0.40 - eave_jag * 0.25
    ao = np.clip(0.74 + fibers * 0.24 - under * 0.32, 0.35, 1.0)
    rough = np.clip(0.92 + (1.0 - fibers) * 0.06, 0.80, 0.98)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 5.0), ao, rough, metal


def _gen_trinh_tuong(rng, h, w):
    import numpy as np
    # Rammed earth (trình tường) with horizontal compaction lifts & coarse pebble inclusions
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    lifts = 6.0
    lt = ((yy / h) * lifts + _noise_x_tileable(rng, h, w, 10, 6) * 0.12) % 1.0
    lift_seam = (lt < 0.08)
    grain = _noise_x_tileable(rng, h, w, 160, 60, 1.0)
    pebbles = np.clip((_noise_x_tileable(rng, h, w, 120, 40, 0.6) - 0.35) * 2.5, 0, 1)
    strata = np.sin(lt * np.pi) * 0.06
    base = np.array([0.82, 0.71, 0.54])
    alb = base * (0.94 + strata[..., None] + grain[..., None] * 0.07 - lift_seam[..., None] * 0.12 + pebbles[..., None] * 0.08)
    height = strata + grain * 0.18 + pebbles * 0.25 - lift_seam * 0.20
    ao = np.clip(0.88 - lift_seam * 0.22 + strata * 0.5, 0.58, 1.0)
    rough = np.clip(0.92 + grain * 0.05, 0.80, 0.98)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 3.8), ao, rough, metal


def _gen_phen_tre(rng, h, w):
    import numpy as np
    # Woven split-bamboo mat (phên tre đan): 2x2 twill herringbone weave
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    strip_w = 32.0
    ix = np.floor(xx / strip_w).astype(int)
    iy = np.floor(yy / strip_w).astype(int)
    ux = (xx % strip_w) / strip_w
    uy = (yy % strip_w) / strip_w
    # 2x2 twill phase
    phase = ((ix + iy) % 4) < 2
    # Rounded cross-section of bamboo strips
    prof_h = np.sin(uy * np.pi) * 0.85
    prof_v = np.sin(ux * np.pi) * 0.85
    height = np.where(phase, prof_h, prof_v)
    gap = np.where(phase, np.abs(uy - 0.5) > 0.44, np.abs(ux - 0.5) > 0.44)
    grain = _noise_x_tileable(rng, h, w, 180, 50, 1.1) * 0.06
    strip_tint = rng.normal(0, 0.04, (64, 8))[ix % 64, iy % 8]
    base = np.array([0.82, 0.70, 0.48])
    alb = base * (0.90 + height[..., None] * 0.16 + strip_tint[..., None] + grain[..., None] - gap[..., None] * 0.30)
    ao = np.clip(0.68 + height * 0.34 - gap * 0.32, 0.32, 1.0)
    rough = np.clip(0.72 + gap * 0.20 + grain * 0.5, 0.52, 0.94)
    metal = np.zeros((h, w))
    return alb, _normal_from_height(height, 5.2), ao, rough, metal


# -----------------------------------------------------------------------------------------------------------
# Sheet Builders
# -----------------------------------------------------------------------------------------------------------

def _render_bands(gens, bands_tbl, w, h, seed):
    import numpy as np
    alb = np.ones((h, w, 4), dtype=np.float64)
    nrm = np.full((h, w, 3), 0.5, dtype=np.float64)
    nrm[..., 2] = 1.0
    orm = np.zeros((h, w, 3), dtype=np.float64)
    for idx, (name, fn) in enumerate(gens.items()):
        x, y, bw, bh = bands_tbl[name]["rect"]
        rng = np.random.default_rng(seed + idx * 97)
        res = fn(rng, bh, bw)
        if len(res) == 6:
            a, n, ao, r, m, al = res
        else:
            a, n, ao, r, m = res
            al = np.ones((bh, bw), dtype=np.float64)
        alb[y:y + bh, x:x + bw, :3] = np.clip(a, 0, 1)
        alb[y:y + bh, x:x + bw, 3] = np.clip(al, 0, 1)
        nrm[y:y + bh, x:x + bw, :] = np.clip(n, 0, 1)
        orm[y:y + bh, x:x + bw, 0] = np.clip(ao, 0, 1)
        orm[y:y + bh, x:x + bw, 1] = np.clip(r, 0.04, 1)
        orm[y:y + bh, x:x + bw, 2] = np.clip(m, 0, 1)
    return alb, nrm, orm


def build_trim_atlas(seed=SEED):
    """Render legacy arch_trim (1024x2048) bands into (albedo_rgba, normal_rgb, orm_rgb) float arrays in 0..1."""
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
    return _render_bands(gens, BANDS, TRIM_W, TRIM_H, seed)


def build_sheet_atlas(sheet, seed=SEED):
    """Render one of ('arch_trim', 'heritage', 'indochine', 'modern', 'highland') into (albedo_rgba, normal_rgb, orm_rgb)."""
    s = norm_sheet(sheet)
    if s == "arch_trim":
        return build_trim_atlas(seed=seed)
    if s == "heritage":
        gens = {
            "ngoi_mui_hai": lambda r, bh, bw: _gen_ngoi(r, bh, bw, rows=4, per=16, moss_amt=0.14),
            "ngoi_am_duong": _gen_ngoi_am_duong,
            "go_lim": lambda r, bh, bw: _gen_wood_planks(r, bh, bw, planks=6, dark=True, pegged=True),
            "da_ong": _gen_da_ong,
            "gach_bat_trang": _gen_gach_bat_trang,
            "vua_voi_reu": _gen_plaster,
            "son_thep_vang": _gen_son_thep_vang,
            "cua_buc_ban": _gen_cua_buc_ban,
        }
        return _render_bands(gens, HERITAGE_BANDS, SHEET_W, SHEET_H, seed + 1001)
    if s == "indochine":
        gens = {
            "tuong_vang_kem": _gen_plaster,
            "cua_chop_xanh": lambda r, bh, bw: _gen_shutter(r, bh, bw, leaves=4, slats=14.0, tint_rgb=(0.76, 0.88, 0.78)),
            "ngoi_ta_reu": lambda r, bh, bw: _gen_ngoi(r, bh, bw, rows=4, per=16, moss_amt=0.34),
            "phao_chi": _gen_stone,
            "gach_bong": _gen_gach_bong,
            "kinh_khung_go": lambda r, bh, bw: _gen_glass(r, bh, bw, bays=2, frame_rgb=(0.68, 0.56, 0.42), frame_metal=0.0),
            "lan_can_sat": _gen_lan_can_sat,
            "bong_gio_co": lambda r, bh, bw: _gen_bong_gio(r, bh, bw, modern=False),
        }
        return _render_bands(gens, INDOCHINE_BANDS, SHEET_W, SHEET_H, seed + 2003)
    if s == "modern":
        gens = {
            "ton_chong_nong": lambda r, bh, bw: _gen_ton(r, bh, bw, waves=32.0),
            "gach_op_granite": _gen_granite,
            "son_ngoai_that": _gen_son_ngoai_that,
            "cua_cuon": _gen_shutter_roll,
            "khung_kinh_nhom": lambda r, bh, bw: _gen_glass(r, bh, bw, bays=2, frame_rgb=(0.30, 0.32, 0.35), frame_metal=0.82),
            "inox": _gen_inox,
            "chuong_cop": _gen_chuong_cop,
            "bong_gio_hien_dai": lambda r, bh, bw: _gen_bong_gio(r, bh, bw, modern=True),
        }
        return _render_bands(gens, MODERN_BANDS, SHEET_W, SHEET_H, seed + 3007)
    if s == "highland":
        gens = {
            "gach_cham": _gen_gach_cham,
            "sa_thach_cham": _gen_sa_thach_cham,
            "phu_dieu_khmer": _gen_phu_dieu_khmer,
            "ngoi_khmer": _gen_ngoi_khmer,
            "tranh_la": _gen_tranh_la,
            "go_nha_san": lambda r, bh, bw: _gen_wood_planks(r, bh, bw, planks=5, dark=False, pegged=True),
            "trinh_tuong": _gen_trinh_tuong,
            "phen_tre": _gen_phen_tre,
        }
        return _render_bands(gens, HIGHLAND_BANDS, SHEET_W, SHEET_H, seed + 4009)
    raise AssertionError(s)


def main():
    import numpy as np
    from PIL import Image
    ap = argparse.ArgumentParser(description="Bake PBR trim sheets into web/assets/game/tex/")
    ap.add_argument("sheets", nargs="*", help="Sheet names (default: all 4 trim_* + arch_trim), e.g. heritage modern")
    a = ap.parse_args()
    todo = [norm_sheet(s) for s in a.sheets] if a.sheets else list(ALL_SHEETS)
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    for s in todo:
        prefix = sheet_prefix(s)
        alb, nrm, orm = build_sheet_atlas(s)
        specs = (
            (f"{prefix}_albedo.webp", alb, "RGBA", dict(quality=84, alpha_quality=92, method=6)),
            (f"{prefix}_normal.webp", nrm, "RGB", dict(quality=82, method=6)),
            (f"{prefix}_orm.webp", orm, "RGB", dict(quality=84, method=6)),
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
