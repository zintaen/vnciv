"""The ground under Copernicus' surface: every 1° tile of GLO-30 with the roofs and crowns of built-up land taken off
(pipeline/ground.py) and the dykes, embankments and railway banks of OpenStreetMap put back. The scenes' relief
(game_relief), the terrain near the player and the country's (game_country) read these, never the raw surface.

    uv run --group h3 --with scipy python -m pipeline.build.game_ground [N10E106 …]    → data/interim/ground/<tile>.tif (float32 m)
"""
from __future__ import annotations

import pickle
import re
import sys

import numpy as np

from ..fetch import RAW, ROOT
from ..ground import banks, ground

SRC, OUT = RAW / "big" / "game_cop_dem_30", ROOT / "data" / "interim" / "ground"
GHSL = [("h3_ghsl_built_100m", "GHS_BUILT_S_E2020", 1e-4), ("game_ghsl_height_100m", "GHS_BUILT_H_ANBH_E2018", 1.0)]  # share of the cell built; m
EDGE = 60  # cells beyond a tile's edge that the rule sees (its widest filter), from the neighbours: no seam


def ground_of(path):
    """A raw GLO-30 file's path → its ground's."""
    p = OUT / path.name
    if not p.exists():
        raise SystemExit(f"{p} is missing: run python -m pipeline.build.game_ground")
    return p


def bank_lines():
    """Dykes, embankments and railways of the extract, bridges and tunnels left out → [[(lon, lat), …]] (cached)."""
    f = OUT / "banks.pkl"
    if f.exists():
        return pickle.loads(f.read_bytes())
    import osmium

    from .game_city import PBF
    out, no = [], (None, "no")
    for o in osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.KeyFilter("embankment", "man_made", "railway")):
        if not o.is_way():
            continue
        t = o.tags
        if t.get("bridge") not in no or t.get("tunnel") not in no:
            continue
        if t.get("embankment") in ("yes", "dyke", "two_sided", "left", "right") or t.get("man_made") in ("dyke", "embankment") or t.get("railway") == "rail":
            ll = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(ll) > 1:
                out.append(ll)
    OUT.mkdir(parents=True, exist_ok=True)
    f.write_bytes(pickle.dumps(out))
    return out


def tile(name, lines):
    """One tile with EDGE cells of its neighbours round it → its ground, written."""
    import rasterio
    from rasterio.merge import merge
    from rasterio.vrt import WarpedVRT
    lat, lon = int(name[1:3]), int(name[4:7])
    path = lambda a, o: SRC / f"Copernicus_DSM_COG_10_N{a:02d}_00_E{o:03d}_00_DEM.tif"  # noqa: E731
    with rasterio.open(path(lat, lon)) as r:
        prof, b, (px, py) = r.profile, r.bounds, r.res
    # (whole cells: the window lies on the tile's own grid)
    box = (b.left - EDGE * px, b.bottom - EDGE * py, b.right + EDGE * px, b.top + EDGE * py)
    near = [path(lat + i, lon + j) for i in (0, -1, 1) for j in (0, -1, 1)]
    z, tr = merge([p for p in near if p.exists()], bounds=box, res=(px, py), nodata=0)
    z = np.nan_to_num(z[0].astype(np.float32))
    h, w = z.shape

    def ghsl(folder, kind, k):
        out = np.zeros((h, w), np.float32)
        for f in sorted((RAW / "big" / folder).glob(f"{kind}_*.zip")):
            with rasterio.open(f"zip://{f}!/{f.stem}.tif") as r, WarpedVRT(r, crs="EPSG:4326", transform=tr, width=w, height=h, resampling=rasterio.enums.Resampling.bilinear,
                                                                           src_nodata=r.nodata, nodata=-1, dtype="float32") as v:
                a = v.read(1)
                out = np.maximum(out, np.where(a > 0, a * k, 0))
        return out
    cover, tall = (ghsl(*s) for s in GHSL)
    cell = 30.0  # (a cell is 30.9 m north and 28 to 30.6 m east here)
    g = ground(z, cell, cover, tall)
    at = lambda L: [((x - tr.c) / px - 0.5, (tr.f - y) / py - 0.5) for x, y in L]  # noqa: E731
    g = banks(z, g, cell, [at(L) for L in lines if any(box[0] < x < box[2] and box[1] < y < box[3] for x, y in L)])
    g[z <= 0] = z[z <= 0]  # (the sea)
    prof.update(driver="GTiff", dtype="float32", compress="deflate", predictor=3, tiled=True, blockxsize=512, blockysize=512, nodata=None)
    OUT.mkdir(parents=True, exist_ok=True)
    out = g[EDGE:h - EDGE, EDGE:w - EDGE].astype("float32")
    assert out.shape == (prof["height"], prof["width"]), (out.shape, prof["height"], prof["width"])
    part = OUT / f"{name}.part.tif"
    with rasterio.open(part, "w", **prof) as r:
        r.write(out, 1)
    part.replace(OUT / path(lat, lon).name)
    d = (z - g)[EDGE:h - EDGE, EDGE:w - EDGE]
    return name, float((d > 1).mean()), float(d.max())


def _one(a):
    return tile(*a)


if __name__ == "__main__":
    from multiprocessing import get_context
    names = sys.argv[1:] or sorted(f"N{m[1]}E{m[2]}" for p in SRC.glob("*_DEM.tif") if (m := re.search(r"_N(\d+)_00_E(\d+)_00", p.name)))
    L = bank_lines()
    print(f"{len(L):,} dykes, embankments and railway banks", flush=True)
    with get_context("spawn").Pool(4) as pool:
        for n, share, most in pool.imap_unordered(_one, [(n, L) for n in names]):
            print(f"    {n}: {share:.1%} of it lowered by over 1 m, at most {most:.0f} m", flush=True)
