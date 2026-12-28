"""Houses in Vietnam as the street tiles keep them, per province: OpenStreetMap first, then Microsoft, then Google Open
Buildings where neither has the house (game_streets.tile's rule: centres both ways, no corner of one inside the other,
boxes under 30 % shared). One table for the 2D packs, the tiles and the design page, with two plausibility tests: houses
still drawn twice (outlines sharing over 30 % of the smaller one) and people a house (WorldPop 2025).

    python tools/house_count.py [lon0,lat0,lon1,lat1]     → data/interim/game/house_count.json (whole country)

ponytail: worked in cells of 0.25°, a pair of outlines across a cell's edge is not compared (about 0.4 % of houses lie
within 30 m of one).
"""
import collections, gzip, json, math, os, pickle, sys, tempfile, time
from multiprocessing import Pool
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT)]
CELL = 0.25
MINS = (0, 10, 20, 40)       # m²
TWICE = 0.3


def key(lon, lat):
    return math.floor(lon / CELL), math.floor(lat / CELL)


def split(job):
    """One source file → its outlines, one file per cell."""
    kind, path, out, box = job
    from pipeline.build.game_city import true_place
    cells = collections.defaultdict(list)
    n = held = part = 0

    def flush():
        nonlocal held, part
        for c, v in cells.items():
            with open(f"{out}/{c[0]}_{c[1]}.{kind}.{os.path.basename(path)}.{part}.npz", "wb") as f:
                np.savez(f, off=np.cumsum([0] + [len(r) for r in v]), pt=np.array([q for r in v for q in r]))
        cells.clear(); held = 0; part += 1

    def add(r):
        nonlocal held
        if len(r) > 1 and r[0] == r[-1]: r = r[:-1]
        if len(r) < 3: return
        x, y = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
        if not box or (box[0] <= x < box[2] and box[1] <= y < box[3]): cells[key(x, y)].append(r); held += 1
        if held >= 500_000: flush()   # (a file holds 15 million)
    if kind == "osm":
        import osmium
        F = osmium.filter.KeyFilter("building")
        for o in osmium.FileProcessor(path).with_locations().with_areas(F).with_filter(F):
            if not o.is_area() or o.tags.get("building") == "no": continue
            for r in o.outer_rings(): add([(q.lon, q.lat) for q in r if q.location.valid()]); n += 1
    else:
        with gzip.open(path, "rt") as f:
            if kind == "gob": f.readline()
            for line in f:
                n += 1
                if kind == "ms":
                    k = line.find("[[[")
                    if k < 0: continue
                    a, b = map(float, line[k + 3:line.find("]", k)].split(",")[:2])
                else:
                    b, a = map(float, line.split(",", 2)[:2])
                if box and not (box[0] - .01 <= a < box[2] + .01 and box[1] - .01 <= b < box[3] + .01): continue
                if kind == "ms":
                    c = json.loads(line)["geometry"]; r = c["coordinates"][0] if c["type"] == "Polygon" else c["coordinates"][0][0]
                    add(true_place([tuple(q[:2]) for q in r], "ms") or [])
                else:
                    g = line.split(",", 4)[4]; k = g.find("((")
                    if k >= 0: add(true_place([tuple(map(float, q.split())) for q in g[k + 2:g.find(")", k)].lstrip("(").split(", ")], "google") or [])
    flush()
    return kind, n


def polys(parts, k):
    import shapely
    out = []
    for p in parts:
        d = np.load(p); n = np.diff(d["off"])
        out.append(shapely.polygons(shapely.linearrings(d["pt"] * k, indices=np.repeat(np.arange(len(n)), n))))
    P = np.concatenate(out) if out else np.zeros(0, object)
    bad = ~shapely.is_valid(P); P[bad] = shapely.make_valid(P[bad])
    return P


def fresh(have, cand, strict):
    """Which of cand the tiles keep beside `have` (game_streets' rule, on shapely)."""
    import shapely
    keep = np.ones(len(cand), bool)
    if not len(have) or not len(cand): return keep
    c, h = shapely.STRtree(have).query(cand)
    if not len(c): return keep
    A, B = cand[c], have[h]
    hit = shapely.contains(B, shapely.centroid(A)) | shapely.contains(A, shapely.centroid(B))
    if strict:
        a, b = shapely.bounds(A), shapely.bounds(B)
        i = np.prod(np.clip(np.minimum(a[:, 2:], b[:, 2:]) - np.maximum(a[:, :2], b[:, :2]), 0, None), 1)
        u = np.prod(a[:, 2:] - a[:, :2], 1) + np.prod(b[:, 2:] - b[:, :2], 1) - i
        hit |= i > .3 * u
        for X, Y in ((A, B), (B, A)):
            rest = np.flatnonzero(~hit)
            if not len(rest): break
            v, w = shapely.get_coordinates(X[rest], return_index=True)
            hit[rest[w[shapely.contains_xy(Y[rest][w], v)]]] = True
    keep[c[hit]] = False
    return keep


def twice(P, src):
    """Pairs sharing over TWICE of the smaller outline → (first, second, {(source, source): pairs})."""
    import shapely
    i, j = shapely.STRtree(P).query(P)
    m = i < j; i, j = i[m], j[m]
    a = shapely.area(shapely.intersection(P[i], P[j])); w = a > TWICE * np.minimum(shapely.area(P[i]), shapely.area(P[j]))
    return i[w], j[w], collections.Counter(zip(src[i[w]].tolist(), src[j[w]].tolist()))


def cell(job):
    c, files = job
    import shapely
    from pipeline.build.osm_full import prov_of
    r = math.radians((c[1] + .5) * CELL)
    k = np.array([111412.84 * math.cos(r) - 93.5 * math.cos(3 * r), 111132.92 - 559.82 * math.cos(2 * r)])
    S = {s: polys([f for f in files if f".{s}." in f], k) for s in ("osm", "ms", "gob")}
    raw = {s: len(P) for s, P in S.items()}
    if raw["ms"]:   # (the same outline in two of the release's files)
        S["ms"] = S["ms"][np.sort(np.unique(np.round(shapely.bounds(S["ms"]), 1), axis=0, return_index=True)[1])]
    ms = S["ms"][fresh(S["osm"], S["ms"], False)]
    first = np.concatenate([S["osm"], ms])
    gob = S["gob"][fresh(first, S["gob"], True)]
    P = np.concatenate([first, gob]); src = np.repeat([0, 1, 2], [len(S["osm"]), len(ms), len(gob)])
    ar = shapely.area(P); q = shapely.get_coordinates(shapely.centroid(P)) / k
    i, j, pairs = twice(P, src)
    pv = prov_of(RAS, q[:, 0], q[:, 1])
    n = np.zeros((len(NAMES) + 1, 3, len(MINS)), np.int64); dbl = np.zeros(len(NAMES) + 1, np.int64)
    for m, a in enumerate(MINS): np.add.at(n[:, :, m], (pv[ar >= a], src[ar >= a]), 1)
    np.add.at(dbl, pv[np.unique(j)], 1)
    x, y = to_map(q[pv > 0, 0], q[pv > 0, 1])
    return raw, n, dbl, pairs, collections.Counter(zip((x // SIDE).astype(int).tolist(), (y // SIDE).astype(int).tolist()))


def init():
    global RAS, NAMES, to_map, SIDE
    from pipeline.build import osm_full, h3grid, game_streets
    RAS, NAMES, _ = osm_full.provinces(); to_map, SIDE = h3grid.to_map, game_streets.SIDE


def people():
    import rasterio
    from pipeline.build.osm_full import prov_of
    f = next((ROOT / "data/raw/big/h3_worldpop_100m").glob("*.tif")); out = np.zeros(len(NAMES) + 1)
    with rasterio.open(f) as d:
        T = d.transform
        for _, w in d.block_windows(1):
            a = d.read(1, window=w); ok = a > 0
            if not ok.any(): continue
            r, c = np.nonzero(ok)
            np.add.at(out, prov_of(RAS, T.c + (c + w.col_off + .5) * T.a, T.f + (r + w.row_off + .5) * T.e), a[ok])
    return out


def main():
    from pipeline.build import game_city as C, osm_full as O
    init(); t0 = time.time()
    box = tuple(map(float, sys.argv[1].split(","))) if len(sys.argv) > 1 else None
    W = int(os.environ.get("WORKERS", 4))
    with tempfile.TemporaryDirectory(dir=ROOT / "data" / "interim") as tmp:
        jobs = [("osm", str(C.PBF), tmp, box)] + [("ms", str(f), tmp, box) for f in C.MS.glob("vn_*.csv.gz")] + [("gob", str(f), tmp, box) for f in O.GOB.glob("vn_*.csv.gz")]
        rows = collections.Counter()
        with Pool(W) as p:
            for s, n in p.imap_unordered(split, jobs): rows[s] += n
        print("split", dict(rows), round(time.time() - t0), "s", flush=True)
        cells = collections.defaultdict(list)
        for f in sorted(Path(tmp).glob("*.npz")): cells[tuple(map(int, f.name.split(".")[0].split("_")))].append(str(f))
        raw, pairs, sq, n, dbl = collections.Counter(), collections.Counter(), collections.Counter(), 0, 0
        with Pool(W, init) as p:
            for a, b, c, d, e in p.imap_unordered(cell, sorted(cells.items(), key=lambda t: -sum(os.path.getsize(f) for f in t[1])), chunksize=1):
                raw.update(a); n = n + b; dbl = dbl + c; pairs.update(d); sq.update(e)
    pop = people(); S = ("osm", "ms", "google")
    out = {"outlines_read": dict(raw), "twice_pairs": {f"{S[a]}+{S[b]}": v for (a, b), v in pairs.items()}, "provinces": {}}
    for i, (code, name) in enumerate(NAMES, 1):
        t = n[i].sum(0)
        out["provinces"][name] = dict(code=code, houses=int(t[0]), **{S[j]: int(n[i][j][0]) for j in range(3)}, at_least={str(m): int(t[k]) for k, m in enumerate(MINS)},
                                      twice=int(dbl[i]), people=round(pop[i]), people_a_house=round(pop[i] / max(1, t[0]), 2))
    t = n[1:].sum(axis=(0, 1))
    out["total"] = dict(houses=int(t[0]), at_least={str(m): int(t[k]) for k, m in enumerate(MINS)}, twice=int(dbl[1:].sum()), people=round(pop[1:].sum()), outside=int(n[0].sum(0)[0]))
    if not box:
        (ROOT / "data/interim/game/house_count.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
        (ROOT / "data/interim/game/house_squares.pkl").write_bytes(pickle.dumps(dict(sq)))
    print(json.dumps({k: v for k, v in out.items() if k != "provinces"}, ensure_ascii=False))
    for k, v in sorted(out["provinces"].items(), key=lambda t: -t[1]["houses"]):
        if v["houses"]: print(k, v)
    print(round(time.time() - t0), "s")


if __name__ == "__main__":
    main()
