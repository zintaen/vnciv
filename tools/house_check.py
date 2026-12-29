"""The houses of a new street archive against those of an earlier one, over the whole country: run before a new archive goes out.

    PYTHONPATH=$PWD uv run --group h3 python tools/house_check.py NEW.pmtiles OLD.pmtiles [OLD2.pmtiles ...]

Writes data/house-check.json for the archive NEW; tools/accuracy.py --gate is red without it, for another archive than the one in
web/data/game/streets.json, and when it holds a fault:
  gone       a house of LEAST m² or more of OLD, half of it or more on no house of NEW, without a named reason: a road that OLD draws elsewhere
             runs over it now (road), or it lies in water (water); those named in
             data/houses-known-gone.json are no new fault, and the list may name none that stands again;
  on_street  own houses with over 1 m² on a carriageway (bridges, tunnels and passages apart), more than in OLD (both on NEW's streets);
  overlap    own houses that lie over a third in another one, more than in OLD."""
import argparse
import gzip
import json
import os
import sys
from collections import Counter
from multiprocessing import get_context
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
OUT, KNOWN = ROOT / "data/house-check.json", ROOT / "data/houses-known-gone.json"  # (KNOWN: named one by one, to be brought back)
LEAST, HIGH = 25.0, 8 | 16 | 8192  # m²; core_roads' flags: bridge, tunnel, covered
WALL = 3.0  # m beside a carriageway: how far an outline reaches that the road's mend takes (the pavement as drawn is wider)


def poly(ring):
    from shapely.geometry import Polygon
    return Polygon(list(zip(ring[0::2], ring[1::2]))).buffer(0)


def meet(a, b, what="intersection"):
    """a ∩ b (or their difference); outlines that GEOS cannot take as they are go in repaired, then on a grid of 1 cm."""
    from shapely import make_valid, set_precision
    from shapely.errors import GEOSException
    for mend in (lambda g: g, make_valid, lambda g: set_precision(make_valid(g), .01), lambda g: set_precision(g.buffer(.02), .01)):
        try:
            return getattr(mend(a), what)(mend(b))
        except GEOSException as e:
            bad = e
    raise bad


def own(t):
    return [r[2:] for r in t["buildings"][:t["ctx"][0]] + t["buildings_ms"][:t["ctx"][1]]]


def every(t):
    return [r[2:] for r in t["buildings"] + t["buildings_ms"]]


def streets(t, over=0.0):
    """[(line, half its width, its carriageway widened by over m)] of the roads on the ground."""
    from shapely.geometry import LineString
    from shapely.ops import unary_union
    from pipeline.build.game_streets import way_width
    line = lambda v: LineString(list(zip(v[0::2], v[1::2])))  # noqa: E731
    core = t.get("core") or {}
    nodes, ways = core.get("nodes", []), core.get("ways", [])
    high = unary_union([line([*nodes[2 * e[0]:][:2], *e[3:], *nodes[2 * e[1]:][:2]]).buffer(12, cap_style="flat") for e in core.get("edges", []) if ways[e[2]][2] & HIGH])
    out = []
    for r, w in zip(t["roads"], t.get("way") or [0] * len(t["roads"])):
        if r[0] <= 4 and len(r) > 4:
            q = line(r[1:])
            h = way_width(w, r[0]) / 2
            out.append((q, h, meet(q.buffer(h + over, cap_style="flat"), high, "difference")))
    return out


def faults(t, now=None):
    """Counter(on_street, overlap) of a square's own houses; the streets: those of now, its later self (the same measure for both)."""
    from shapely import STRtree
    A, S, C = [poly(r) for r in own(t)], [s for _, _, s in streets(now or t)], Counter()
    if not A:
        return C
    tree, on = STRtree(A), Counter()
    for s in S:
        for i in tree.query(s):
            on[i] += meet(A[i], s).area
    C["on_street"] = sum(v > 1 for v in on.values())
    C["overlap"] = sum(any(j != i and min(p.area, A[j].area) > 0 and meet(p, A[j]).area > min(p.area, A[j].area) / 3 for j in tree.query(p)) for i, p in enumerate(A))
    return C


def gone(a, b):
    """The own houses of square a that are not in b, its later self → [(m², x, y, the share still under a roof, reason or "")]."""
    from shapely import STRtree
    from shapely.ops import unary_union
    have = {tuple(r) for r in every(b)}
    lost = [r for r in own(a) if tuple(r) not in have]
    if not lost:
        return []
    B = [poly(r) for r in every(b)]
    tree, out, mended, wet = STRtree(B), [], None, None
    for r in lost:
        p = poly(r)
        if p.area < LEAST:
            continue
        left = unary_union([meet(B[i], p) for i in tree.query(p)]).area / p.area
        if left > .495:
            continue
        if mended is None:
            was = unary_union([q for q, _, _ in streets(a)]).buffer(.3)
            mended = unary_union([meet(new.buffer(h + WALL, cap_style="flat"), s) for q, h, s in streets(b, WALL) for new in (q.difference(was),) if not new.is_empty])
            wet = meet(unary_union([poly(w) for w in b.get("water", [])]), unary_union([poly(w) for w in b.get("land", [])]), "difference")
        why = "road" if meet(mended, p).area > 1 else "water" if meet(wet, p).area > p.area / 2 else ""
        c = p.representative_point()
        out.append((round(p.area), round(c.x), round(c.y), round(left, 2), why))
    return out


_R = {}


def _read(f, k):
    from pmtiles.reader import MmapSource, Reader
    if (os.getpid(), f) not in _R:
        _R[os.getpid(), f] = Reader(MmapSource(open(f, "rb")))
    return _R[os.getpid(), f].get(12, *k)


def _one(job):
    old, new, k = job
    a, b = _read(old, k), _read(new, k)
    if a == b:
        n = faults(json.loads(gzip.decompress(a)))
        return k, None, n, n
    if not b:
        return k, [(0, 0, 0, 0, "")], Counter(), Counter()
    a, b = json.loads(gzip.decompress(a)), json.loads(gzip.decompress(b))
    try:
        return k, gone(a, b), faults(a, b), faults(b)
    except Exception as e:
        raise RuntimeError(f"square {k[0]}/{k[1]}: {e}") from e


def compare(old, new, workers):
    from pmtiles.reader import MmapSource, all_tiles
    keys = sorted((x, y) for (_, x, y), _ in all_tiles(MmapSource(open(old, "rb"))))
    was, now, rows, n = Counter(), Counter(), [], 0
    with get_context("fork").Pool(workers) as pool:
        for k, L, a, b in pool.imap_unordered(_one, [(old, new, k) for k in keys], 128):
            n += L is not None
            was, now = was + a, now + b
            rows += [[*k, *r] for r in L or ()]
    rows.sort(key=lambda r: (r[6], -r[2], r))
    why = Counter(r[6] or "none" for r in rows)
    return dict(archive=Path(old).name, squares=len(keys), changed=n, gone=dict(why), on_street=[was["on_street"], now["on_street"]], overlap=[was["overlap"], now["overlap"]],
                rows=rows)


def verdict(doc, archive, known=None):
    """[what is wrong] with a data/house-check.json for the archive the page reads."""
    if known is None:
        known = {tuple(r[:5]) for r in json.loads(KNOWN.read_text())["rows"]} if KNOWN.exists() else set()
    if doc.get("archive") != archive:
        return [f"houses: {archive} was never compared with the archives before it (data/house-check.json is for {doc.get('archive')}): run tools/house_check.py"]
    out = [] if doc.get("against") else ["houses: compared with no archive"]
    still = set()
    for c in doc.get("against", []):
        lost = {tuple(r[:5]) for r in c["rows"] if not r[6]}
        still |= lost & known
        if bad := sorted(lost - known):
            out.append(f"houses: {len(bad)} of {LEAST:.0f} m² and more in {c['archive']} are gone without a reason: {bad[:5]}")
        out += [f"houses: {c[k][1]} {what} (in {c['archive']}: {c[k][0]})" for k, what in (("on_street", "stand on a carriageway"), ("overlap", "lie over a third in another")) if c[k][1] > c[k][0]]
    if back := sorted(known - still):
        out.append(f"houses: {len(back)} stand again but are still in {KNOWN.name}, take them out: {back[:5]}")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("new")
    ap.add_argument("old", nargs="+")
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--workers", type=int, default=os.cpu_count())
    o = ap.parse_args()
    doc = dict(what="The houses of the street archive against those of the archives before it (tools/house_check.py). on_street, overlap: [before, now] over every square of the earlier archive. rows: the houses gone.",
               archive=Path(o.new).name, columns=["square x", "square y", "m2", "x", "y", "share still under a roof", "reason"], against=[])
    for f in o.old:
        doc["against"].append(c := compare(f, o.new, o.workers))
        print({k: v for k, v in c.items() if k != "rows"}, flush=True)
    one = lambda c: json.dumps(dict(c, rows=0), ensure_ascii=False)[:-2] + "[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in c["rows"]) + "\n]}"  # noqa: E731
    body = ",\n".join(map(one, doc["against"]))
    Path(o.out).write_text(json.dumps(dict(doc, against=0), indent=1, ensure_ascii=False).replace('"against": 0', f'"against": [\n{body}\n ]') + "\n")
    bad = verdict(json.loads(Path(o.out).read_text()), Path(o.new).name)
    print("\n".join(bad) or "houses: nothing gone without a reason, no more on streets or in each other")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
