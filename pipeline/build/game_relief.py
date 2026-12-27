"""City DEM relief grids: Copernicus GLO-30 (30 m) then GLO-90 (90 m) with ETOPO1 fallback.

Builds compact web/data/game/relief.json (< 150 kB raw) with n=31 integer-metre grids
for scenes in manifest.json that have non-trivial terrain relief (> 4 m after
bare-earth filtering of DSM building/canopy spikes), skipping flat delta cities and sea atolls.

    uv run python -m pipeline.build.game_relief
"""
from __future__ import annotations

import datetime as dt
import json
import math
from pathlib import Path

import numpy as np

from ..fetch import RAW, ROOT
from ..geo import R_EARTH_KM
from .game_country import bilinear, cop_name
from .game_ground import ground_of

COP_30_DIR = RAW / "big" / "game_cop_dem_30"
COP_90_DIR = RAW / "big" / "game_cop_dem_90"
ETOPO_CSV = RAW / "etopo" / "etopo_vn.csv"
MANIFEST = ROOT / "web" / "data" / "game" / "manifest.json"
OUT = ROOT / "web" / "data" / "game" / "relief.json"

R_M = R_EARTH_KM * 1000.0
RELIEF_N = 31
RELIEF_THRESHOLD_M = 4
# Morphological opening kernel sizes (~990 m) to suppress tall-building/tree spikes in Copernicus DSM
_OPEN_K_30 = 33
_OPEN_K_90 = 11


def _cop_path(base_dir: Path, kind_tag: str, lat_deg: int, lon_deg: int) -> Path:
    name = cop_name(lat_deg, lon_deg).replace("_COG_30_", f"_{kind_tag}_")
    return base_dir / f"{name}.tif"


def _morph_open_2d(patch: np.ndarray, k: int) -> np.ndarray:
    """2D grayscale morphological opening (erode then dilate) with k x k structuring element."""
    h, w = patch.shape
    if h < k or w < k or k < 3:
        return patch
    pad = k // 2
    pe = np.pad(patch, pad, mode="edge")
    eroded = np.lib.stride_tricks.sliding_window_view(pe, (k, k)).min(axis=(2, 3))
    pd = np.pad(eroded, pad, mode="edge")
    return np.lib.stride_tricks.sliding_window_view(pd, (k, k)).max(axis=(2, 3))


class DemSampler:
    """Cached Copernicus GLO-30 (priority), GLO-90, and ETOPO1 elevation sampler."""

    def __init__(self, etopo_keys: set[tuple[int, int]] | None = None):
        self._tiles: dict[tuple[str, int, int], tuple[np.ndarray, float, float, float] | None] = {}
        self._etopo: dict[tuple[int, int], float] | None = None
        if etopo_keys is not None and ETOPO_CSV.exists():
            self._load_etopo(etopo_keys)

    def _load_etopo(self, keys: set[tuple[int, int]] | None = None) -> None:
        if not ETOPO_CSV.exists():
            self._etopo = {}
            return
        got: dict[tuple[int, int], float] = {}
        with open(ETOPO_CSV) as f:
            next(f)
            next(f)
            for line in f:
                la, lo, z = line.split(",")
                k = (round(float(la) * 60), round(float(lo) * 60))
                if keys is None or k in keys:
                    got[k] = float(z)
        self._etopo = got

    def _get_tile(self, res: str, lat_deg: int, lon_deg: int) -> tuple[np.ndarray, float, float, float] | None:
        key = (res, lat_deg, lon_deg)
        if key in self._tiles:
            return self._tiles[key]
        if res == "30":
            path = _cop_path(COP_30_DIR, "COG_10", lat_deg, lon_deg)
        else:
            path = _cop_path(COP_90_DIR, "COG_30", lat_deg, lon_deg)
        if not path.exists():
            self._tiles[key] = None
            return None
        import rasterio

        with rasterio.open(ground_of(path) if res == "30" else path) as r:
            arr = r.read(1).astype(np.float32)
            tr = r.transform
        arr[~np.isfinite(arr)] = np.nan
        entry = (arr, float(tr.c), float(tr.f), float(tr.a))
        self._tiles[key] = entry
        return entry

    def has_cop_coverage(self, lons: np.ndarray, lats: np.ndarray) -> tuple[bool, bool]:
        """Return (any_30m, any_90m) availability for the 1-degree cells covered by lons/lats."""
        cells = set(zip(np.floor(lats).astype(int).tolist(), np.floor(lons).astype(int).tolist()))
        any_30 = any(self._get_tile("30", la, lo) is not None for la, lo in cells)
        any_90 = any(self._get_tile("90", la, lo) is not None for la, lo in cells)
        return any_30, any_90

    def sample_points(self, lons: np.ndarray, lats: np.ndarray) -> tuple[list[int], list[str]]:
        """Sample elevations in integer metres (clamped >= 0) and return (z_list, sources_used).

        Priority per point: Copernicus 30m -> Copernicus 90m -> ETOPO1.
        """
        lons = np.asarray(lons, dtype=np.float64).ravel()
        lats = np.asarray(lats, dtype=np.float64).ravel()
        npts = lons.size
        vals = np.full(npts, np.nan, dtype=np.float64)
        used_30 = False
        used_90 = False
        used_etopo = False

        cell_keys = (np.floor(lats).astype(int) + 90) * 1000 + np.floor(lons).astype(int) + 180
        unique_cells = np.unique(cell_keys)

        for res_tag in ("30", "90"):
            missing = np.isnan(vals)
            if not missing.any():
                break
            for ck in unique_cells:
                m = missing & (cell_keys == ck)
                if not m.any():
                    continue
                lat_deg = int(ck) // 1000 - 90
                lon_deg = int(ck) % 1000 - 180
                tile = self._get_tile(res_tag, lat_deg, lon_deg)
                if tile is None:
                    continue
                arr, west, north, px = tile
                cx = (lons[m] - west) / px - 0.5
                cy = (north - lats[m]) / px - 0.5
                # If NaN falls adjacent to nodata pixels in bilinear stencil, mask cleanly
                sample = bilinear(np.nan_to_num(arr, nan=0.0), cx, cy)
                valid_mask = ~np.isnan(bilinear(np.where(np.isnan(arr), np.nan, 1.0), cx, cy))
                if not valid_mask.any():
                    continue
                idx_m = np.flatnonzero(m)
                vals[idx_m[valid_mask]] = sample[valid_mask]
                if res_tag == "30":
                    used_30 = True
                else:
                    used_90 = True

        still_missing = np.isnan(vals)
        if still_missing.any():
            if self._etopo is None:
                self._load_etopo(None)
            used_etopo = True
            for idx in np.flatnonzero(still_missing):
                ek = (round(float(lats[idx]) * 60), round(float(lons[idx]) * 60))
                vals[idx] = self._etopo.get(ek, 0.0)

        z = [max(0, int(round(float(v)))) for v in vals]
        srcs: list[str] = []
        if used_30:
            srcs.append("game_cop_dem_30")
        if used_90:
            srcs.append("game_cop_dem_90")
        if used_etopo:
            srcs.append("etopo")
        return z, srcs

    def bare_earth_relief(self, lon: float, lat: float, half_m: float, kx: float, ky: float) -> float | None:
        """Estimate bare-earth relief (max - min) across the scene patch via morphological opening.

        Filters out narrow skyscraper / forest canopy spikes in Copernicus DSM.
        Returns None if Copernicus DEM is unavailable for the scene centre tile.
        """
        west = lon - half_m / kx
        east = lon + half_m / kx
        south = lat - half_m / ky
        north = lat + half_m / ky
        lat_deg = math.floor(lat)
        lon_deg = math.floor(lon)

        tile = self._get_tile("30", lat_deg, lon_deg)
        k_open = _OPEN_K_30
        if tile is None:
            tile = self._get_tile("90", lat_deg, lon_deg)
            k_open = _OPEN_K_90
        if tile is None:
            return None

        arr, twest, tnorth, px = tile
        h, w = arr.shape
        c0 = max(0, int(math.floor((west - twest) / px - 0.5)) - k_open)
        c1 = min(w, int(math.ceil((east - twest) / px - 0.5)) + k_open + 1)
        r0 = max(0, int(math.floor((tnorth - north) / px - 0.5)) - k_open)
        r1 = min(h, int(math.ceil((tnorth - south) / px - 0.5)) + k_open + 1)
        if c1 <= c0 or r1 <= r0:
            return None
        patch = np.maximum(0.0, np.nan_to_num(arr[r0:r1, c0:c1], nan=0.0))
        opened = _morph_open_2d(patch, k_open)
        # Crop back to the interior square if margin exists
        mr0 = min(k_open, r1 - r0 - 1) if (r1 - r0) > 2 * k_open else 0
        mr1 = (r1 - r0) - mr0 if (r1 - r0) > 2 * k_open else (r1 - r0)
        mc0 = min(k_open, c1 - c0 - 1) if (c1 - c0) > 2 * k_open else 0
        mc1 = (c1 - c0) - mc0 if (c1 - c0) > 2 * k_open else (c1 - c0)
        core = opened[mr0:mr1, mc0:mc1]
        if core.size == 0:
            return None
        return float(core.max() - core.min())


def city_grid_lonlat(lon: float, lat: float, half_m: float, n: int) -> tuple[np.ndarray, np.ndarray, float, float, float]:
    """Return (lons, lats, step_m, kx, ky) row by row from south-west for an n x n city grid."""
    ky = R_M * math.pi / 180.0
    kx = ky * math.cos(math.radians(lat))
    step = 2.0 * half_m / (n - 1)
    xs = -half_m + np.arange(n, dtype=np.float64) * step
    ys = -half_m + np.arange(n, dtype=np.float64) * step
    gx, gy = np.meshgrid(xs, ys)  # row j from south, col i from west
    lons = lon + gx.ravel() / kx
    lats = lat + gy.ravel() / ky
    return lons, lats, step, kx, ky


def build(
    manifest_path: Path = MANIFEST,
    out_path: Path = OUT,
    n: int = RELIEF_N,
    min_relief_m: int = RELIEF_THRESHOLD_M,
) -> dict:
    """Build web/data/game/relief.json from manifest scenes + Copernicus 30m/90m DEM."""
    man = json.loads(manifest_path.read_text())
    cities = man["cities"]
    sampler = DemSampler()

    scenes: dict[str, dict] = {}
    used_sources: set[str] = set()
    for c in cities:
        lon, lat, half_m = float(c["lon"]), float(c["lat"]), float(c["half_m"])
        lons, lats, step, kx, ky = city_grid_lonlat(lon, lat, half_m, n)
        has30, has90 = sampler.has_cop_coverage(lons, lats)
        if not (has30 or has90):
            continue
        bare_rel = sampler.bare_earth_relief(lon, lat, half_m, kx, ky)
        if bare_rel is None or bare_rel <= min_relief_m:
            continue
        z, srcs = sampler.sample_points(lons, lats)
        if max(z) - min(z) <= min_relief_m:
            continue
        primary_src = srcs[0]
        used_sources.update(srcs)
        scenes[c["id"]] = {
            "n": n,
            "step_m": round(step, 1),
            "z": z,
            "src": primary_src,
        }

    out = {
        "version": 1,
        "built": dt.date.today().isoformat(),
        "sources": sorted(used_sources) if used_sources else ["game_cop_dem_90"],
        "rules": [
            f"Elevation grids (n={n} × {n}, integer metres row-by-row from south-west, sea/negative clamped to 0) "
            f"for scenes in manifest.json whose bare-earth Copernicus DSM relief exceeds {min_relief_m} m.",
            "Sampling order per grid vertex: Copernicus GLO-30 (30 m, bilinear) when the 1° COG_10 tile is local, "
            "else Copernicus GLO-90 (90 m, bilinear), with ETOPO1 (1′) fallback outside tile coverage.",
            "Flat delta and atoll scenes whose bare-earth relief (after 2D morphological opening suppresses "
            f"narrow building/canopy spikes) is <= {min_relief_m} m are omitted to keep the relief payload compact.",
        ],
        "scenes": scenes,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    txt = json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    out_path.write_text(txt)
    print(f"game_relief: {len(scenes)}/{len(cities)} scenes -> {out_path.relative_to(ROOT)} ({len(txt.encode())} B)")
    return out


if __name__ == "__main__":
    build()
