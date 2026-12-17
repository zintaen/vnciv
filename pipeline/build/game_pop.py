"""WorldPop 2025 population grids per city scene (web/data/game/pop.json).

Samples the constrained 100 m Vietnam population raster
(data/raw/big/h3_worldpop_100m/vnm_pop_2025_CN_100m_R2025A_v1.tif) over each
scene square in web/data/game/manifest.json into an n=8 sub-grid (people/km²),
plus scene-wide mean density (`around`) and peak cell density (`busiest`).

    uv run python -m pipeline.build.game_pop
"""
from __future__ import annotations

import datetime as dt
import json
import math
from pathlib import Path

import numpy as np

from ..fetch import RAW, ROOT
from ..geo import R_EARTH_KM

WORLDPOP_TIF = RAW / "big" / "h3_worldpop_100m" / "vnm_pop_2025_CN_100m_R2025A_v1.tif"
MANIFEST = ROOT / "web" / "data" / "game" / "manifest.json"
OUT = ROOT / "web" / "data" / "game" / "pop.json"

R_M = R_EARTH_KM * 1000.0
GRID_N = 8


def build(
    manifest_path: Path = MANIFEST,
    tif_path: Path = WORLDPOP_TIF,
    out_path: Path = OUT,
    n: int = GRID_N,
) -> dict:
    """Aggregate WorldPop 2025 headcounts into per-scene n x n density grids -> pop.json."""
    if not tif_path.exists():
        raise FileNotFoundError(f"Missing WorldPop raster: {tif_path}")

    import rasterio
    from rasterio.windows import from_bounds

    man = json.loads(manifest_path.read_text())
    cities_in = man["cities"]
    cities_out: dict[str, dict] = {}

    with rasterio.open(tif_path) as ds:
        nodata = ds.nodata
        for c in cities_in:
            lon = float(c["lon"])
            lat = float(c["lat"])
            half_m = float(c["half_m"])
            ky = R_M * math.pi / 180.0
            kx = ky * math.cos(math.radians(lat))
            dlon = half_m / kx
            dlat = half_m / ky
            west, east = lon - dlon, lon + dlon
            south, north = lat - dlat, lat + dlat

            win = from_bounds(west, south, east, north, ds.transform).round_offsets().round_lengths()
            arr = ds.read(1, window=win, boundless=True, fill_value=0.0).astype(np.float64)
            wtr = ds.window_transform(win)

            valid = np.isfinite(arr) & (arr > 0.0)
            if nodata is not None and np.isfinite(nodata):
                valid &= arr != nodata

            cell_sums = np.zeros(n * n, dtype=np.float64)
            total_pop = 0.0

            if valid.any():
                rows, cols = np.nonzero(valid)
                vals = arr[rows, cols]
                plon = wtr.c + (cols + 0.5) * wtr.a
                plat = wtr.f + (rows + 0.5) * wtr.e
                xs = (plon - lon) * kx
                ys = (plat - lat) * ky
                in_sq = (xs >= -half_m) & (xs <= half_m) & (ys >= -half_m) & (ys <= half_m)
                if in_sq.any():
                    xs = xs[in_sq]
                    ys = ys[in_sq]
                    vals = vals[in_sq]
                    total_pop = float(vals.sum())
                    cell_m = (2.0 * half_m) / n
                    ci = np.clip(np.floor((xs + half_m) / cell_m).astype(int), 0, n - 1)
                    cj = np.clip(np.floor((ys + half_m) / cell_m).astype(int), 0, n - 1)
                    np.add.at(cell_sums, cj * n + ci, vals)

            cell_km2 = ((2.0 * half_m / n) / 1000.0) ** 2
            scene_km2 = (2.0 * half_m / 1000.0) ** 2
            g = [int(round(float(v) / cell_km2)) for v in cell_sums]
            around = int(round(total_pop / scene_km2)) if scene_km2 > 0 else 0
            busiest = max(g) if g else 0
            cities_out[c["id"]] = {
                "busiest": busiest,
                "around": around,
                "n": n,
                "g": g,
            }

    out = {
        "version": 1,
        "built": dt.date.today().isoformat(),
        "sources": ["h3_worldpop_100m"],
        "rules": [
            "Population density (people/km²) summed from WorldPop 2025 Constrained 100 m pixel centres inside each "
            "scene square of web/data/game/manifest.json.",
            f"Per city record: around = total people in square divided by scene area (km²); busiest = max sub-cell "
            f"density (people/km²); g = flat {n}×{n} row-major grid from south-west to north-east (j*n + i).",
        ],
        "cities": cities_out,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    txt = json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    out_path.write_text(txt)
    print(f"game_pop: {len(cities_out)} scenes -> {out_path.relative_to(ROOT)} ({len(txt.encode())} B)")
    return out


if __name__ == "__main__":
    build()
