"""Notable buildings of the whole country: which of them stand on their own outline of OpenStreetMap, and does a second witness agree?

  uv run --no-project --with numpy --with scipy --with shapely python -m pipeline.notable osm.sqlite RAW POINTS OUT.json
RAW: folder with game_google_buildings and h3_ms_buildings; POINTS: the work folder of pipeline.outline_shift (centres, table).

The gate for them (docs/STREET_RULES.md): centre within place_centre_m, direction within place_turn_deg. The witnesses are the
outlines of Google and Microsoft; their sheets are shifted, so each is first moved by what the OTHER houses within 400 m say
(at least 8 pairs), else by the table. So this proves an outline against its neighbours; that all of them together stand
right on the ground is known to about 2 m only. An outline that OSM took over from Microsoft or Google proves nothing.
One machine-drawn outline is itself metres off now and then, so one witness alone can confirm but not condemn.
States: proven | place (centre agrees, direction does not) | differs (both witnesses lie more than sources_differ_m from OSM and
within place_centre_m of each other: a person decides) | weak (a witness does not agree, but the two do not back each other either,
there is only one, or no houses of OSM near by tie them to the map: not proven, not refuted) | alone (no second witness) |
inside (the map has only a ground or a point; the building in it is named, to be confirmed) | none (no outline at all)."""
import gzip
import json
import math
import sqlite3
import struct
import sys
from collections import Counter, defaultdict
from multiprocessing import Pool
from pathlib import Path

import numpy as np

from pipeline.name_rule import label

from .outline_shift import Shift, centre, scale
from .street.rules import LIMITS

NEAR, SAME = 400, .35


# What the page says beside a building in each state; proven ones need no word.
SAYS = {k: "vị trí chưa kiểm chứng" for k in ("place", "differs", "weak", "alone", "inside", "none")}


def number(v):
    try:
        return float(str(v).split()[0].replace(",", "."))
    except (ValueError, IndexError):
        return 0


def kind(t):
    """What makes it notable, or None. Schools and small hotels are no landmarks; an area's own list may add them."""
    b, a, tall = t.get("building"), t.get("amenity"), number(t.get("building:levels")) >= 15 or number(t.get("height")) >= 50
    if t.get("name"):
        for k, hit in (("market", a == "marketplace" or b == "market"), ("mall", t.get("shop") in ("mall", "department_store")),
                       ("station", t.get("railway") == "station" or b == "train_station" or a == "bus_station" or t.get("aeroway") == "terminal"),
                       ("hospital", a == "hospital" or b == "hospital"), ("university", a in ("university", "college") or b == "university"),
                       ("museum or stage", t.get("tourism") in ("museum", "gallery") or a in ("theatre", "arts_centre", "library", "planetarium")),
                       ("monument", "historic" in t or t.get("tourism") == "attraction"),
                       ("worship", a == "place_of_worship" or b in ("church", "cathedral", "temple", "pagoda", "mosque", "chapel")),
                       ("stadium", t.get("leisure") in ("stadium", "sports_centre") or b == "stadium"),
                       ("government", t.get("office") == "government" or a in ("townhall", "courthouse", "embassy") or b == "government"),
                       ("hotel", t.get("tourism") == "hotel" and (number(t.get("building:levels")) >= 8 or number(t.get("stars")) >= 4)),
                       ("flats", b == "apartments")):
            if hit:
                return k
    return "tower" if tall and b else None


def ring(g):
    """The largest ring of a stored geometry, lon and lat."""
    n = struct.unpack_from("<I", g, 0)[0]
    L = struct.unpack_from(f"<{n}I", g, 4)
    P, o = [], 4 + 4 * n
    for k in L:
        P.append(np.array(struct.unpack_from(f"<{2 * k}i", g, o), float).reshape(-1, 2) / 1e7)
        o += 8 * k
    return max(P, key=lambda p: np.ptp(p[:, 0]) * np.ptp(p[:, 1]))


def turn(*R):
    """Direction of outlines in metres, folded at 90 degrees; every side counts by its length."""
    d = np.concatenate([np.diff(np.r_[P, P[:1]], axis=0) for P in R])
    t, w = np.arctan2(d[:, 1], d[:, 0]) * 4, np.hypot(*d.T)
    return math.degrees(math.atan2((w * np.sin(t)).sum(), (w * np.cos(t)).sum())) / 4


def choose(db):
    """-> [{osm, name, kind, prov, at, ring or None, state}]"""
    import shapely
    c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    names = [p[1] for p in json.loads(c.execute("select v from meta where k='provinces'").fetchone()[0])]
    out, B = [], []
    for prov, ot, oid, lon, lat, g, t in c.execute("select prov,otype,oid,lon,lat,geom,tags from feat where fam='building' and otype!='n'"):
        if not g:
            continue
        B.append((lon, lat, g, ot, oid))
        if '"name"' in t or "building:levels" in t or '"height"' in t:
            t = json.loads(t)
            k = kind(t)
            if k:
                r = ring(g)
                if len(r) > 2:
                    out.append(dict(osm=f"{ot}{oid}", name=t.get("name"), kind=k, prov=names[prov - 1] if prov else None, at=[lon, lat], ring=r))
    T = shapely.STRtree(shapely.points(np.array([b[:2] for b in B])))
    done, seen = {o["osm"] for o in out}, set()
    tree = shapely.STRtree(shapely.points(np.array([o["at"] for o in out])))
    n0 = len(out)
    for prov, ot, oid, lon, lat, g, t in c.execute("select prov,otype,oid,lon,lat,geom,tags from feat where fam in ('amenity','market','worship','heritage','railway','shop','landuse') and tags like '%\"name\"%'"):
        i, t = f"{ot}{oid}", json.loads(t)
        k = kind(t)
        if not k or i in done or i in seen or not prov:
            continue
        seen.add(i)
        r = ring(g) if ot != "n" and g else ()
        area = shapely.make_valid(shapely.Polygon(r)) if len(r) > 3 else None
        pt = shapely.Point(lon, lat)
        near = tree.query(area if area is not None else pt.buffer(.0006), predicate="intersects")
        if any(out[j]["kind"] == k or out[j]["name"] == t["name"] for j in near if j < n0):
            continue  # (its building carries the name itself)
        Q = T.query(area if area is not None else pt.buffer(.001), predicate="intersects")[:3000]
        R = [(j, shapely.Polygon(q)) for j in Q for q in [ring(B[j][2])] if len(q) > 2]
        j = max(((p.area, j) for j, p in R if area is not None or p.contains(pt)), default=(0, None))[1]
        out.append(dict(osm=i, name=t["name"], kind=k, prov=names[prov - 1], at=[lon, lat], ring=None if j is None else ring(B[j][2]), house=None if j is None else f"{B[j][3]}{B[j][4]}"))
    return out


def outlines(job):
    """Outlines of one file whose first corner lies in one of the squares asked for."""
    k, f, want = job
    out = []
    with gzip.open(f, "rt") as h:
        if k == "gob":
            h.readline()
        for l in h:
            if k == "gob":
                y, x = map(float, l.split(",", 2)[:2])
                if (int(x * 1000), int(y * 1000)) not in want:
                    continue
                g = l.split(",", 4)[4]
                i = g.find("((")
                r = [tuple(map(float, p.split())) for p in g[i + 2:g.find(")", i)].lstrip("(").split(", ")] if i >= 0 else []
            else:
                i = l.find("[[[")
                if i < 0:
                    continue
                x, y = map(float, l[i + 3:l.find("]", i)].split(",")[:2])
                if (int(x * 1000), int(y * 1000)) not in want:
                    continue
                r = [p[:2] for p in json.loads("[" + l[i + 2:l.find("]]", i)] + "]]")]
            if len(r) > 3:
                out.append(((int(x * 1000), int(y * 1000)), np.array(r)))
    return k, out


def judge(o, W, near, shift):
    """o: a building; W {source: outlines around}; near {source: (east, north, pairs) the neighbours say}"""
    import shapely
    k = np.array(scale(o["at"][1]))
    P = o["ring"] * k
    p = shapely.make_valid(shapely.Polygon(P))
    c0, best, copy = np.array(p.centroid.coords[0]), {}, False
    t = shift.at(*o["at"])
    for s, L in W.items():
        n = near.get(s)
        add = -np.array(n[:2]) if n and n[2] >= 8 else np.array(t[:2] if s == "ms" else t[2:4])
        G = [([r * k], shapely.make_valid(shapely.Polygon(r * k))) for r in L]
        room = shapely.transform(p.buffer(2), lambda v: v - add)  # (a palace is often drawn in several pieces: together they are one more candidate)
        I = [(R, q) for R, q in G if 0 < q.area < 2 * p.area and q.intersection(room).area > .7 * q.area]
        if len(I) > 1:
            G.append(([v for R, _ in I for v in R], shapely.union_all([q for _, q in I])))
        for R, q0 in G:
            if q0.is_empty or q0.area < .4 * p.area or q0.area > 2.5 * p.area:
                continue
            c = np.array(q0.centroid.coords[0])
            if math.dist(c, c0) < SAME and abs(q0.area / p.area - 1) < .03:
                copy = True
                continue
            q = shapely.transform(q0, lambda v: v + add)
            both = q.intersection(p).area / max(q.union(p).area, 1)
            if both > (.5 if len(R) == 1 else .75) and both > best.get(s, {}).get("both", 0):
                best[s] = dict(by={"ms": "microsoft", "gob": "google"}[s], both=round(both, 2), off=round(math.dist(c + add, c0), 1), c=c + add,
                               turn=round(abs((turn(*(v[:-1] for v in R)) - turn(P[:-1] if (P[0] == P[-1]).all() else P) + 45) % 90 - 45), 1), moved_by="neighbours" if n and n[2] >= 8 else "table" if t[5] == 1 else "nothing")
    if not best:
        return dict(state="alone", **({"copied": True} if copy else {}))
    if any(v["moved_by"] == "nothing" for v in best.values()):  # (no houses of OSM within 5 km, at most its roads: Google's own frame is 2.4 m off or more, so it says nothing about a metre)
        tied = {s: v for s, v in best.items() if v["moved_by"] != "nothing"}
        if not tied:
            v = min(best.values(), key=lambda v: v["off"])
            del v["c"]
            return dict(state="weak", **v, witnesses=len(best))
        best = tied
    V = sorted(best.values(), key=lambda v: (v["off"] > LIMITS["place_centre_m"], v["turn"] > LIMITS["place_turn_deg"], v["off"]))
    v = V[0]
    if len(V) == 2:
        v["apart"] = round(math.dist(V[0]["c"], V[1]["c"]), 1)
    state = "proven" if v["off"] <= LIMITS["place_centre_m"] and v["turn"] <= LIMITS["place_turn_deg"] else "place" if v["off"] <= LIMITS["place_centre_m"] else \
        "differs" if len(V) == 2 and v["off"] > LIMITS["sources_differ_m"] and v["apart"] <= LIMITS["place_centre_m"] else "weak"
    v["witnesses"] = len(V)
    del v["c"]
    return dict(state=state, **v)


def neighbours(L, work):
    """What the other houses within NEAR metres say about each source's offset from OSM: median of like pairs round the best place."""
    from scipy.spatial import cKDTree

    from .outline_shift import load, vote
    O, out = np.load(Path(work) / "osm_all.npy"), [{} for _ in L]
    O = O[(O[:, 2] > 12) & (O[:, 2] < 5000)]
    at = np.array([o["at"] for o in L])
    around = cKDTree(O[:, :2]).query_ball_point(at, NEAR / 108000)
    for s in ("ms", "gob"):
        Q = load(work, s)
        TQ = cKDTree(Q[:, :2])
        for i, I in enumerate(around):
            k = np.array(scale(at[i][1]))
            I = [j for j in I if math.dist(O[j, :2] * k, at[i] * k) > 8]
            if len(I) < 8:
                continue
            I = I[:: len(I) // 400 + 1]
            D = np.array([(Q[j, :2] - O[a, :2]) * k for a, J in zip(I, TQ.query_ball_point(O[I, :2], 24 / 108000)) for j in J if abs(math.log(Q[j, 2] / O[a, 2])) < .35]).reshape(-1, 2)
            D = D[np.hypot(*D.T) > SAME]  # (copies say nothing)
            if len(D) < 8:
                continue
            e, n, clear = vote(D)
            m = D[np.hypot(D[:, 0] - e, D[:, 1] - n) < 2]
            if clear > 1.6 and len(m) >= 8:
                out[i][s] = (*np.median(m, 0), len(m))
    return out


def main(db, raw, work, dest):
    L = choose(db)
    H = [o for o in L if o["ring"] is not None]
    print(len(L), "notable places;", len(H), "with a building", flush=True)
    reach = defaultdict(list)
    for n, o in enumerate(H):  # (squares of about 100 m round the whole building)
        c = centre(np.r_[o["ring"], o["ring"][:1]])
        o["at"] = [float(v) for v in c[:2]] if c else o["at"]
        r = max(np.ptp(o["ring"][:, 0]), np.ptp(o["ring"][:, 1])) / 2 + .0003
        for x in range(int((o["at"][0] - r) * 1000), int((o["at"][0] + r) * 1000) + 1):
            for y in range(int((o["at"][1] - r) * 1000), int((o["at"][1] + r) * 1000) + 1):
                reach[x, y].append(n)
    raw, want = Path(raw), set(reach)
    J = [("gob", str(f), want) for f in raw.glob("game_google_buildings/vn_*.csv.gz")] + [("ms", str(f), want) for f in raw.glob("h3_ms_buildings/vn_*.csv.gz")]
    J.sort(key=lambda j: -Path(j[1]).stat().st_size)
    W = [defaultdict(list) for _ in H]
    with Pool(6) as p:
        for s, R in p.imap_unordered(outlines, J):
            for c, r in R:
                for n in reach[c]:
                    W[n][s].append(r)
    N, S = neighbours(H, work), Shift(Path(work) / "outline_shift.json.gz")
    for o, w, n in zip(H, W, N):
        v = judge(o, w, n, S)
        if "house" in o:
            v["witness"], v["state"] = v["state"], "inside"
        o.update(v)
    out = defaultdict(list)
    for o in L:
        o.setdefault("state", "none")
        r = o.pop("ring")
        o["label"], why = label(o["name"])
        if why:
            o["hidden"] = why
        o["at"] = [round(v, 7) for v in o["at"]]
        if r is not None:
            o["outline"] = np.round(r, 7).tolist()
        out[o.pop("prov") or "outside"].append(o)
    Path(dest).write_text(json.dumps(dict(source="OpenStreetMap (ODbL); witnesses: Google Open Buildings, Microsoft building footprints", says=SAYS, provinces={k: sorted(v, key=lambda o: (o["state"], o["kind"], o["name"] or "")) for k, v in sorted(out.items())}), ensure_ascii=False, separators=(",", ":")))
    C = ("proven", "place", "differs", "weak", "alone", "inside", "none")
    print(f"{'':16}" + "".join(f"{c:>9}" for c in ("all", *C)))
    for k, v in sorted(out.items(), key=lambda t: -len(t[1])) + [("all", [o for v in out.values() for o in v])]:
        n = Counter(o["state"] for o in v)
        print(f"{k:16}{len(v):9}" + "".join(f"{n[c]:9}" for c in C))


def demo():
    k = np.array(scale(10.7))
    box = np.array([[0, 0], [40, 0], [40, 20], [0, 20], [0, 0]], float)
    a = math.radians(3)
    R = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
    o = dict(at=[106.7 + 20 / k[0], 10.7 + 10 / k[1]], ring=box / k + [106.7, 10.7])
    none = type("S", (), {"at": lambda *_: [0, 0, 0, 0, "sure", 1]})()
    far = lambda b, e: {"gob": [(b + e) / k + [106.7, 10.7]]}
    say = lambda w, n: judge(o, w, {"gob": (*n, 20)}, none)["state"]
    assert say(far(box * [1, 1.05], (7, -4)), (7, -4)) == "proven"
    assert say(far((box - [20, 10]) @ R.T + [20, 10], (7, -4)), (7, -4)) == "place"
    assert say(far(box, (7, -4)), (4, -4)) == "weak"
    assert judge(o, far(box * [1, 1.05], (0, 0)), {}, type("S", (), {"at": lambda *_: [0, 0, 0, 0, "sure", 0]})())["state"] == "weak"
    half = [np.minimum(box, [20, 99]), np.maximum(box, [20, 0])]
    assert say({"gob": [(h + (7, -4)) / k + [106.7, 10.7] for h in half]}, (7, -4)) == "proven"  # (drawn in two pieces)
    two = lambda e: judge(o, {**far(box, (3, 0)), "ms": far(box, (e, 0))["gob"]}, {"gob": (0, 0, 20), "ms": (0, 0, 20)}, none)["state"]
    assert two(3.5) == "differs" and two(-3) == "weak" and two(.5) == "proven"
    assert judge(o, far(box, (0, 0)), {}, none) == dict(state="alone", copied=True)
    assert kind({"name": "Chợ", "amenity": "marketplace"}) == "market" and kind({"building": "yes", "building:levels": "30"}) == "tower" and kind({"building": "yes", "name": "x"}) is None


    for n in ("Hospital_KhoaMat Stories 5", "Comming soon", "Nhà ông Mận", "UBND phường 8 cũ", "Dolphinarium (closed?)", "CT2", "Lô B", "46", "94(2)", None):
        assert label(n)[0] is None, n
    for n in ("GO! Hà Nam", "Chợ cũ Hồng Ngự", "Chợ Cũ", "Chung cư 242/16", "Nhà thờ Đức Bà", "Nhà Bà Nà Hotel", "Chung Cư The Gold View", "Tháp 7 tầng", "Bà Nà", "Chùa Bà", "GEM"):
        assert label(n)[0] == n, (n, label(n))
    assert label("Nhà thờ An Thới;Nhà Thờ Hưng Văn")[0] == "Nhà thờ An Thới"


if __name__ == "__main__":
    demo() if len(sys.argv) == 1 else main(*sys.argv[1:])
