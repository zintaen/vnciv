"""The built site for the spare host, GitHub Pages, which takes 1 GB at most (CI: pages.yml after the Cloudflare deploy; gates.yml as a check).

    python3 tools/spare_host.py dist      # changes dist/

The vehicles' models (two thirds of the site) go out: the tile store holds each of them under its hash (data/web-assets.json) and lets
the site's addresses read it. The site's own vehicle manifest then names the store's copy (ext/game/vehicles_catalog.js takes either).
Red when what stays is over MAX: leave out one more kind of file here, or let the spare host go.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAX = 950_000_000  # bytes
DIR = "assets/game/vehicles"


def slim(dist, listed):
    """Takes the listed vehicles' models out of dist and points its manifest at the store → how many went."""
    path = dist / DIR / "manifest.json"
    man = json.loads(path.read_text())
    n = 0
    for v in man["vehicles"].values():
        e = listed["files"].get(f"web/{DIR}/{v['file']}")
        if e and (f := dist / DIR / v["file"]).is_file():
            f.unlink()
            v["file"] = listed["cdn"] + e["name"]
            n += 1
    path.write_text(json.dumps(man, ensure_ascii=False, separators=(",", ":")))
    return n


def main(dist, limit=MAX):
    n = slim(dist, json.loads((ROOT / "data/web-assets.json").read_text()))
    size = sum(f.stat().st_size for f in dist.rglob("*") if f.is_file())
    print(f"spare host: {n} vehicle models read from the store, {size / 1e6:.0f} MB stay (limit {limit / 1e6:.0f})")
    if not n or size > limit:
        sys.exit("spare host: " + ("no vehicle model was taken out: did the manifest or data/web-assets.json change?" if not n
                                   else "too big for GitHub Pages (tools/spare_host.py)"))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
