"""Houses a player loses beside a changed road: the live street archive against a new one, each tile laid out by its own version of the page.
Counts the live houses within 30 m of a changed stretch that the new one no longer draws (gone: under 20 % of the floor left) or cuts
(under 85 %). Run it before a new archive goes out; it exits 1 when there is such a house, and lists them. --named takes a file of its own
lines: those houses are accepted by name (no more of each than the file says), any other one still fails.

    PYTHONPATH=$PWD uv run --group h3 python tools/house_loss.py LIVE.pmtiles NEW.pmtiles --live v2026.12.6 [--new HEAD] [--named FILE]
"""
import argparse
import gzip
import json
import math
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from shapely import Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
NEAR, GONE, CUT = 30.0, 0.2, 0.85  # m from a changed stretch; the shares of a house's floor left
SAME = 2.0  # m: a named house and a counted one this close in one square are the same
LINE = re.compile(r"square \((\d+), (\d+)\) house at (-?[\d.]+), (-?[\d.]+) m: (?:gone|cut) \((\d+)% ")
LAYOUT = """
import { readFileSync } from "node:fs";
const { plan } = await import(process.argv[1]);
const out = JSON.parse(readFileSync(process.argv[2], "utf8")).map((t) => { const p = plan(t, {}); return [...p.buildings, ...p.ms].map((r) => r.slice(2)); });
process.stdout.write(JSON.stringify(out));
"""


def lines(roads):
    return unary_union([Polygon().boundary] + [__import__("shapely").LineString(list(zip(r[1::2], r[2::2]))) for r in roads if len(r) >= 5])


def moved(a, b):
    """The parts of the two tiles' roads that are not the other's (None: the same roads)."""
    if a["roads"] == b["roads"]:
        return None
    p, q = lines(a["roads"]), lines(b["roads"])
    d = unary_union([p.difference(q.buffer(0.3)), q.difference(p.buffer(0.3))])
    return None if d.is_empty else d.buffer(NEAR)


def losses(old, new, near):
    """[(x, y, share of floor left)] of the houses `old` near the changed stretches, against the houses `new` (rings x, y, x, y ...)."""
    polys = lambda rings: [p for p in (Polygon(list(zip(r[0::2], r[1::2]))).buffer(0) for r in rings if len(r) >= 6) if p.area > 4]  # noqa: E731
    kept = unary_union(polys(new))
    out = []
    for p in polys(old):
        if p.intersects(near) and (left := p.intersection(kept).area / p.area) < CUT:
            out.append((round(p.centroid.x, 1), round(p.centroid.y, 1), round(left, 2)))
    return out


def named(text):
    """{square: [(x, y, share of floor left)]} of the lines this tool printed."""
    out = {}
    for m in LINE.finditer(text):
        out.setdefault((int(m[1]), int(m[2])), []).append((float(m[3]), float(m[4]), int(m[5]) / 100))
    return out


def accepted(listed, sq, x, y, left):
    """Is this house one of the named ones, with no less floor than named? Each name answers for one house."""
    for h in listed.get(sq, []):
        if math.hypot(h[0] - x, h[1] - y) <= SAME and (h[2] < GONE or left >= h[2] - 0.02):
            listed[sq].remove(h)
            return True
    return False


def layout(rev, tiles, tmp):
    """The houses each tile draws, laid out by the page's plan() of the version `rev`."""
    web = tmp / rev.replace("/", "_")
    web.mkdir()
    tar = subprocess.run(["git", "-C", ROOT, "archive", rev, "web/js"], check=True, capture_output=True).stdout
    subprocess.run(["tar", "-xf", "-", "-C", web], input=tar, check=True)
    (web / "tiles.json").write_text(json.dumps(tiles))
    run = ["node", "--input-type=module", "-e", LAYOUT, str(web / "web/js/ext/game/detail/tiles.js"), str(web / "tiles.json")]
    return json.loads(subprocess.run(run, check=True, capture_output=True, text=True).stdout)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("live_archive")
    ap.add_argument("new_archive")
    ap.add_argument("--live", required=True, help="git revision of the version that is live")
    ap.add_argument("--new", default="HEAD")
    ap.add_argument("--named", help="a file of this tool's lines: houses accepted by name")
    o = ap.parse_args()
    from pmtiles.reader import MmapSource, all_tiles  # (here: the count of the names alone needs no archive)
    was = dict(all_tiles(MmapSource(open(o.live_archive, "rb"))))
    keys, pairs, near = [], [], []
    for k, v in all_tiles(MmapSource(open(o.new_archive, "rb"))):
        u = was.get(k)
        if u is None or u == v:
            continue
        a, b = (json.loads(gzip.decompress(t)) for t in (u, v))
        if (d := moved(a, b)) is not None:
            keys.append(k[1:])
            pairs.append((a, b))
            near.append(d)
    listed = named(Path(o.named).read_text()) if o.named else {}
    n = ok = 0
    if keys:
        with tempfile.TemporaryDirectory() as tmp:
            old = layout(o.live, [a for a, _ in pairs], Path(tmp))
            new = layout(o.new, [b for _, b in pairs], Path(tmp))
        for sq, h, g, d in zip(keys, old, new, near):
            for x, y, left in losses(h, g, d):
                if accepted(listed, tuple(sq), x, y, left):
                    ok += 1
                    continue
                n += 1
                print(f"square {sq} house at {x}, {y} m: {'gone' if left < GONE else 'cut'} ({left:.0%} of the floor left)")
    print(f"{len(keys)} squares with a changed road; live houses gone or cut within {NEAR:.0f} m of one: {n}" + (f" beyond the {ok} accepted by name" if o.named else ""))
    return 1 if n else 0


if __name__ == "__main__":
    sys.exit(main())
