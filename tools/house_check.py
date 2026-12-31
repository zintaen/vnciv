"""The houses of a new street archive against those of an earlier one, over the whole country: run before a new archive goes out.

    PYTHONPATH=$PWD uv run --group h3 python tools/house_check.py NEW.pmtiles OLD.pmtiles [OLD2.pmtiles ...]

Writes data/house-check.json for the archive NEW; tools/accuracy.py --gate is red without it, for another archive than the one in
web/data/game/streets.json, and when it holds a fault:
  gone       a house of LEAST m² or more of OLD, half of it or more on no house that NEW draws, that is proven real: Google's height raster shows a
             building under half of it or more, and no house stands within BESIDE m. Others have a reason: a road that OLD draws elsewhere runs over it
             now (road), it lies in water (water), a house stands there or beside it (beside: mostly the same one from another source; how many of these
             the raster shows with less than a third under a roof is told as beside_seen), or the raster shows none (no proof). Those named in
             data/houses-known-gone.json are no new fault, the list may name none that stands again, and it may not hold more than LOST per thousand;
             a square that is gone with streets in it is a fault;
             NOT SEEN by this gate: a real house lost beside one that stays. In a town one always stands within BESIDE m, so such a loss counts as
             "beside" and is never red. beside_seen is the class to look in (3,503 in 2026.12.8's archive against 2026.12.7's; of 40 drawn at
             random over half were real). 2026.12.9 counts by how much of its roof the house that stays covers, not by distance;
  on_street  own houses with over 1, 2, 5 or 10 m² (LINES) on a carriageway (bridges, tunnels and passages apart), each archive on its OWN streets, as a
             player sees it: more than in OLD at any of the lines. On NEW's streets both (on_new_streets) are only told: since 2026.12.8 the smallest
             streets are drawn 2.8 m wide, not 3.0 (road_room.LANE), and OLD's houses, cut at the wider ones, would look better by 10 cm on each side;
  over_rule  Google's houses that the builder's own rule (game_streets.overlap_new, GIVES) would not let stand beside OSM's and Microsoft's, as
             drawn: the own houses of the square and of the eight around it (the rows kept of neighbours are never drawn, and OLD's lack roofs that stand);
  over_half  own houses that lie over half in another one: both more than in OLD per thousand houses. Over a third (overlap) is only told.
             Since 30 Dec 2026 over_half is judged on the squares that both archives have. Those that only NEW has are counted by themselves
             (new_squares), are always printed, and may hold no more than NEW_HALF: the 1,309 first ones came with 245 houses that Google drew twice,
             1.0 per thousand against 0.54 elsewhere. The number may only be made smaller; 2026.12.9 takes the doubled outlines out where they are read (HQ 292)."""
import argparse
import gzip
import json
import os
import sys
from collections import Counter
from functools import lru_cache
from multiprocessing import get_context
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
OUT, KNOWN = ROOT / "data/house-check.json", ROOT / "data/houses-known-gone.json"  # (KNOWN: named one by one, to be brought back)
LEAST, HIGH = 25.0, 8 | 16 | 8192  # m²; core_roads' flags: bridge, tunnel, covered
BESIDE, LOST = 8.0, .01  # m from a house that is gone to the nearest that stands; of a thousand houses, how many proven ones may be named as gone
AROUND = 60.0  # m beyond its edge that a square's houses are asked against its neighbours'
LINES = (1, 2, 5, 10)  # m² of a house on a carriageway
NEW_HALF = 245  # houses over half in another in squares that the earlier archive lacks: today's, only to be lowered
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


def faults(t, now=None, beside=()):
    """beside: rows of OSM's and Microsoft's houses drawn in the squares around. Counter({each of LINES: own houses with more on a street, houses, over_rule, over_half, overlap}) of a square; the streets: its own, or those of now, its later self."""
    from shapely import STRtree
    from pipeline.build.game_streets import overlap_new
    A, S, C = [poly(r) for r in own(t)], [s for _, _, s in streets(now or t)], Counter()
    C["houses"] = len(A)
    if not A:
        return C
    tree, on = STRtree(A), Counter()
    for s in S:
        for i in tree.query(s):
            on[i] += meet(A[i], s).area
    for q in LINES:
        C[q] = sum(v > q for v in on.values())
    share = lambda i, p: max((meet(p, A[j]).area / min(p.area, A[j].area) for j in tree.query(p) if j != i and min(p.area, A[j].area) > 0), default=0)  # noqa: E731
    most = [share(i, p) for i, p in enumerate(A)]
    C["overlap"], C["over_half"] = sum(v > 1 / 3 for v in most), sum(v > .5 for v in most)
    nm, g = t["ctx"][1], (t.get("gob") or (0, 0))[0]  # (Google's rows are the last of the square's own)
    ms, rings = t["buildings_ms"], lambda rows: [list(zip(r[2::2], r[3::2])) for r in rows]  # noqa: E731
    google = rings(ms[nm - g:nm])
    C["over_rule"] = len(google) - len(overlap_new(rings(t["buildings"][:t["ctx"][0]] + ms[:nm - g] + list(beside)), google))
    return C


def gone(a, b, beside=()):
    """The own houses of square a that are not in b, its later self (beside: rows drawn in the squares around it)
    → [(m², x, y, the share still under a roof, reason or "", m to the nearest house that stands, its ring)]."""
    from shapely import STRtree
    from shapely.ops import unary_union
    there = own(b) + [r[2:] for r in beside]
    have = {tuple(r) for r in there}
    lost = [r for r in own(a) if tuple(r) not in have]
    if not lost:
        return []
    B = [poly(r) for r in there]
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
        out.append((round(p.area), round(c.x), round(c.y), round(left, 2), why, round(min((p.distance(B[i]) for i in tree.query(p.buffer(BESIDE))), default=99.0), 1), r))
    return out


_R = {}


def _read(f, k):
    from pmtiles.reader import MmapSource, Reader
    if (os.getpid(), f) not in _R:
        _R[os.getpid(), f] = Reader(MmapSource(open(f, "rb")))
    return _R[os.getpid(), f].get(12, *k)


@lru_cache(60)
def _tile(f, k):
    d = _read(f, k)
    return json.loads(gzip.decompress(d)) if d else None


def around(f, k, google=True):
    """The rows that the eight squares around k draw within AROUND m of it, in k's metres; google: with Google's."""
    from pipeline.build.game_streets import M, SIDE
    side, out = SIDE * M, []
    for dx, dy in ((x, y) for x in (-1, 0, 1) for y in (-1, 0, 1) if x or y):
        if not (t := _tile(f, (k[0] + dx, k[1] + dy))):
            continue
        ms = t["buildings_ms"][:t["ctx"][1] - (0 if google else (t.get("gob") or (0, 0))[0])]
        for r in t["buildings"][:t["ctx"][0]] + ms:
            q = [*r[:2], *(v + (-dy if i % 2 else dx) * side for i, v in enumerate(r[2:]))]
            if min(map(abs, q[2::2])) < side / 2 + AROUND and min(map(abs, q[3::2])) < side / 2 + AROUND:
                out.append(q)
    return out


NONE = dict(ctx=[0, 0], buildings=[], buildings_ms=[], roads=[])


def _one(job):
    old, new, k = job
    a, b = _tile(old, k) or NONE, _tile(new, k)  # (no a: a square that is new)
    try:
        lost = gone(a, b or NONE, around(new, k)) if a != b else None
        if not b and a["roads"]:
            lost.append((0, 0, 0, 0, "street", 0, ()))
        return k, lost, faults(a, None, around(old, k, False)) if a is not NONE else None, faults(b, None, around(new, k, False)) if b else Counter(), faults(a, b) if b else Counter()
    except Exception as e:
        raise RuntimeError(f"square {k[0]}/{k[1]}: {e}") from e


def raster(rows):
    """[the share of each house (square x, y, ..., its ring last) under which Google's height raster shows a building; -1: no raster there]"""
    import numpy as np
    from shapely import contains_xy
    from pipeline.build.game_country import to_lonlat
    from pipeline.build.game_heights import fetch_squares
    from pipeline.build.game_streets import M, SIDE
    from pipeline.build.shore_houses import raster as shown
    if not rows:
        return []
    fetch_squares({(r[0], r[1]) for r in rows})
    P, no = [], []
    for i, r in enumerate(rows):
        p = poly(r[-1])
        x0, y0, x1, y1 = p.bounds
        X, Y = (v.ravel() for v in np.meshgrid(np.arange(x0 + 1, max(x1, x0 + 1.1), 2), np.arange(y0 + 1, max(y1, y0 + 1.1), 2)))
        q = contains_xy(p.buffer(.6), X, Y)
        P.append(np.stack([(r[0] + .5) * SIDE + X[q] / M, (r[1] + .5) * SIDE - Y[q] / M], 1))
        no += [i] * int(q.sum())
    P = np.concatenate(P)
    b, there = shown(*to_lonlat(P[:, 0], P[:, 1]))
    n, s, h = (np.bincount(no, weights=w, minlength=len(rows)) for w in (None, b.astype(float), there.astype(float)))
    return [round(float(s[i] / n[i]), 2) if n[i] and h[i] == n[i] else -1 for i in range(len(rows))]


def tally(old, squares, shown=raster):
    """What _one says of every square → the comparison with the archive old, as it stands in data/house-check.json."""
    was, now, laid, rows, all_, n = Counter(), Counter(), Counter(), [], 0, 0
    fresh = Counter(squares=0, houses=0, over_half=0)
    for k, L, a, b, c in squares:
        if a is None:  # (a square that OLD lacks)
            fresh.update(squares=1, houses=b["houses"], over_half=b["over_half"])
        all_, n = all_ + 1, n + (L is not None)
        was.update(a), now.update(b), laid.update(c)
        rows += [[*k, *r] for r in L or ()]
    ask = [r for r in rows if not r[6]]
    for r, v in zip(ask, shown(ask)):
        r[6], r[8] = "beside" if r[7] < BESIDE else "" if v >= .5 else "no proof", v
    rows = sorted((r if len(r) == 9 and not isinstance(r[8], (list, tuple)) else [*r[:8], None] for r in rows), key=lambda r: (r[6], -r[2], r[:6]))
    lines = lambda C: {str(q): [C[q], now[q]] for q in LINES}  # noqa: E731
    return dict(archive=Path(old).name, squares=all_, changed=n, gone=dict(Counter(r[6] or "lost" for r in rows)), beside_seen=sum(r[6] == "beside" and r[8] >= .5 and r[5] < 1 / 3 for r in rows),
                no_raster=sum(r[8] == -1 for r in rows), on_street=lines(was), on_new_streets=lines(laid),
                **{k: [was[k], now[k]] for k in ("houses", "over_rule", "over_half", "overlap")}, new_squares=dict(fresh), rows=rows)


def compare(old, new, workers):
    from pmtiles.reader import MmapSource, all_tiles
    keys = sorted({(x, y) for f in (old, new) for (_, x, y), _ in all_tiles(MmapSource(open(f, "rb")))})
    with get_context("fork").Pool(workers) as pool:
        L = list(pool.imap_unordered(_one, [(old, new, k) for k in keys], 128))
    return tally(old, L)  # (the workers and their squares are out of memory before the raster is read)


def told(c):
    """The line on the squares that the earlier archive lacks: printed whatever the verdict."""
    q = c.get("new_squares") or dict(squares=0, houses=0, over_half=0)
    return f"{q['over_half']} of {q['houses']} in the {q['squares']} squares that {c['archive']} lacks lie over half in another (at most {NEW_HALF}; not compared with it)"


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
            out.append(f"houses: {len(bad)} of {LEAST:.0f} m² and more in {c['archive']} are gone, proven by the raster: {bad[:5]}")
        out += [f"houses: {now} stand with over {q} m² on a carriageway of their own archive (in {c['archive']}: {was})" for q, (was, now) in c["on_street"].items() if now > was]
        n, m = c["houses"]
        if len(lost) * 1000 > LOST * n:
            out.append(f"houses: {len(lost)} proven ones of {c['archive']} are gone, over {LOST} of a thousand")
        if cut := [r[:2] for r in c["rows"] if r[6] == "street"]:
            out.append(f"houses: {len(cut)} squares of {c['archive']} with streets are gone: {cut[:5]}")
        if c["over_rule"][1] * n > c["over_rule"][0] * m:
            out.append(f"houses: {c['over_rule'][1]} of {m} stand against the builder's rule for two sources (in {c['archive']}: {c['over_rule'][0]} of {n})")
        new = c.get("new_squares") or dict(squares=0, houses=0, over_half=0)
        h, m = c["over_half"][1] - new["over_half"], m - new["houses"]  # (in the squares that both have)
        if h * n > c["over_half"][0] * m:
            out.append(f"houses: {h} of {m} lie over half in another (in {c['archive']}: {c['over_half'][0]} of {n})")
        if new["over_half"] > NEW_HALF:
            out.append(f"houses: {told(c)}")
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
    doc = dict(what="The houses of the street archive against those of the archives before it (tools/house_check.py). on_street (by m² on it, each archive on its own streets), on_new_streets (both on the new ones: told, no fault), houses, over_rule, over_half, overlap (told, no fault): [before, now] over every square of either archive; new_squares: what of now lies in squares the earlier archive lacks. rows: the houses gone.",
               archive=Path(o.new).name, columns=["square x", "square y", "m2", "x", "y", "share still under a roof", "reason", "m to the nearest house", "share the raster shows"], against=[])
    for f in o.old:
        doc["against"].append(c := compare(f, o.new, o.workers))
        print({k: v for k, v in c.items() if k != "rows"}, flush=True)
    one = lambda c: json.dumps(dict(c, rows=0), ensure_ascii=False)[:-2] + "[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in c["rows"]) + "\n]}"  # noqa: E731
    body = ",\n".join(map(one, doc["against"]))
    Path(o.out).write_text(json.dumps(dict(doc, against=0), indent=1, ensure_ascii=False).replace('"against": 0', f'"against": [\n{body}\n ]') + "\n")
    bad = verdict(json.loads(Path(o.out).read_text()), Path(o.new).name)
    print("\n".join("houses: " + told(c) for c in doc["against"]))
    print("\n".join(bad) or "houses: none gone that is proven, no more on streets or in each other")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
