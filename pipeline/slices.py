"""A tile archive on the public store in slices. The CDN keeps no file over 512 MB at its edge (each read then goes to the bucket: 194 ms against
95, 2026-12-28), so a bigger archive is uploaded cut every `slice` bytes: <name>.0.pmtiles, <name>.1.pmtiles, … It stays one file everywhere
else (web/dev, its sha256, every tool); its manifest says "slice": bytes. The game's reader does the same cut: web/js/ext/h3/pmtiles.js sliced."""
import functools
import json
from pathlib import Path

SLICE = 256 << 20  # (under wrangler's 300 MiB for one upload)
WHOLE_MAX = 500_000_000  # an archive over this goes up in slices
ROOT = Path(__file__).resolve().parent.parent


def named(s, k):
    """A name or URL of the whole → of its slice k."""
    return f"{s.removesuffix('.pmtiles')}.{k}.pmtiles"


def slices(arc):
    """[(name, offset, bytes)] of the files an archive is on the store."""
    n, size = arc["bytes"], arc.get("slice")
    if not size:
        return [(arc["file"], 0, n)]
    return [(named(arc["file"], k), at, min(size, n - at)) for k, at in enumerate(range(0, n, size))]


def pieces(arc, a, b):
    """[(name, from, to)] of the store's files that hold bytes a..b (both in), the ends within each."""
    return [(f, max(a, at) - at, min(b, at + n - 1) - at) for f, at, n in slices(arc) if at <= b and a < at + n]


@functools.cache
def find(file, web=ROOT / "web/data"):
    """The archive of that file name in the site's manifests, or None."""
    for p in ("h3.json", "game/manifest.json", "game/country.json", "game/streets.json", "game/far.json"):
        todo = [json.loads((web / p).read_text())] if (web / p).exists() else []
        for o in todo:
            if o.get("file") == file and "bytes" in o:
                return o
            todo += [v for v in o.values() if isinstance(v, dict)]
    return None
