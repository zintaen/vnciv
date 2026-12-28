"""How much of the street squares' dry ground lies in the sea: the sea is what lies outside the true coast of the 2D map (coast2d_10,
islands2d), a second reading of the shore; within TOL m of it both may be right. Goal 0.
  uv run --group h3 python tools/sea_tiles.py [archive.pmtiles] [x0,x1,y0,y1]     (without one: the live archive)"""
import gzip
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pipeline.build.ext_z_on_land import Water  # noqa: E402
from pipeline.build.shore_houses import dry_in_sea  # noqa: E402


def main(path, box=None):
    from pmtiles.reader import MmapSource, all_tiles
    land = [(r, a, b) for r, a, b, _ in Water().land]
    n, bad = 0, []
    for (_, x, y), raw in all_tiles(MmapSource(open(path, "rb"))):
        if box and not (box[0] <= x <= box[1] and box[2] <= y <= box[3]):
            continue
        n += 1
        m2 = dry_in_sea(json.loads(gzip.decompress(raw)), x, y, land)
        if m2:
            bad.append((m2, x, y))
    bad.sort(reverse=True)
    print(f"{n:,} squares, {len(bad):,} with dry ground in the sea, {sum(b[0] for b in bad) / 1e6:.2f} km²; worst (m², x, y): {bad[:12]}")
    return bad


if __name__ == "__main__":
    a = sys.argv[1:]
    f = Path(a[0]) if a and a[0].endswith(".pmtiles") else ROOT / "web/dev/streets" / json.loads((ROOT / "web/data/game/streets.json").read_text())["archive"]["file"]
    b = next(([int(v) for v in s.split(",")] for s in a if "," in s), None)
    sys.exit(1 if main(f, b) else 0)
