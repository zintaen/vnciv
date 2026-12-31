"""One more area for the list everybody claims from (clusters.json): the square of 380 m that holds a point, anywhere in the country.

    python3 -m pipeline street area CITY LAT LON          what is there: streets, metres, metres with round photos; writes nothing
    python3 -m pipeline street area CITY LAT LON --add    the same, and into clusters.json (a main developer commits it: the list is code, no part of a street's pull request)

CITY: two to five small letters, the first part of the area's number (hcm, hn, dn, hue ...). Its grid lies round the middle of the nearest city of the game and is kept in
clusters.json (`grids`), so a square keeps its number for ever. Streets come from OpenStreetMap over Overpass, the photo cover from Mapillary with the key of this
computer: no file of a maintainer is needed. A stretch is a piece of a way between two junctions and belongs to the one square its middle lies in."""
import collections
import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from .. import osm_fixes
from . import rules
from .machine import KEY
from .measure.metres import scale
from .plan import HERE, ROOT

SQUARE, MIDDLE = 380., 60  # metres; the square round the city's middle is CITY-60-60, so that no number is negative
HCM = (106.6985, 10.7722, 10.775)  # the first grid: its middle, and the latitude its metres were reckoned at
ROADS = ("trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "pedestrian")
SINCE = 2023  # photos from this year on, as `measure` takes them
UA = {"User-Agent": "generic-client/1.0"}


def answer(url, head=None, data=None, tries=3):
    for k in range(tries):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url, data=data, headers={**UA, **(head or {})}), timeout=90).read())
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            if k == tries - 1 or getattr(e, "code", 500) in (400, 401, 403):
                raise SystemExit(f"{urllib.parse.urlparse(url).hostname} does not answer ({getattr(e, 'code', type(e).__name__)}): try again later") from None
            time.sleep(15 * (k + 1))


def grid(J, city, lat, lon):
    """-> (lon, lat, latitude of its metres) of the middle of the city's grid, kept in J for the next time"""
    G = J.setdefault("grids", {"hcm": list(HCM)})
    if city not in G:
        C = json.loads((ROOT / "web/data/game/manifest.json").read_text(encoding="utf-8"))["cities"]
        c = min(C, key=lambda c: math.hypot(c["lat"] - lat, c["lon"] - lon))
        G[city] = [c["lon"], c["lat"], c["lat"]]
    return G[city]


def square(g, city, lon, lat):
    kx, ky = scale(g[2])
    return f"{city}-{round((lon - g[0]) * kx / SQUARE) + MIDDLE:02d}-{round((lat - g[1]) * ky / SQUARE) + MIDDLE:02d}"


def box(g, cid, more=0.):
    """west, south, east, north of a square, with a rim of `more` metres"""
    kx, ky = scale(g[2])
    i, j = (int(n) - MIDDLE for n in cid.split("-")[1:])
    r = SQUARE / 2 + more
    return g[0] + (i * SQUARE - r) / kx, g[1] + (j * SQUARE - r) / ky, g[0] + (i * SQUARE + r) / kx, g[1] + (j * SQUARE + r) / ky


def ways(b):
    """[(way, name, kind, line)] of the streets in a box, with the project's corrections"""
    w, s, e, n = b
    q = f'[out:json][timeout:60];way["highway"~"^({"|".join(ROADS)})(_link)?$"]["area"!="yes"]({s},{w},{n},{e});out tags geom;'
    W = {}
    for x in answer("https://overpass-api.de/api/interpreter", data=urllib.parse.urlencode({"data": q}).encode())["elements"]:
        t = osm_fixes.tags(x["id"], x["tags"])
        L = osm_fixes.line(x["id"], [(p["lon"], p["lat"]) for p in x["geometry"]])
        W[x["id"]] = (x["id"], t.get("name", ""), t["highway"].replace("_link", ""), [tuple(p) for p in L])
    return list(W.values())


def photos(b, step=90.):
    """[(lon, lat, round?)] since SINCE"""
    token, (w, s, e, n) = KEY.read_text().strip(), b
    kx, ky = scale((s + n) / 2)
    I, Q = {}, [(x, y, step) for x in range(0, int((e - w) * kx) + 1, int(step)) for y in range(0, int((n - s) * ky) + 1, int(step))]
    while Q:
        x, y, a = Q.pop()
        c = ",".join(f"{v:.7f}" for v in (w + x / kx, s + y / ky, w + (x + a) / kx, s + (y + a) / ky))
        R = answer(f"https://graph.mapillary.com/images?fields=id,is_pano,computed_geometry,geometry&limit=2000&start_captured_at={SINCE}-01-01T00:00:00Z&bbox={c}", {"Authorization": "OAuth " + token})["data"]
        if len(R) >= 2000 and a > 12:
            Q += [(x + i * a / 2, y + j * a / 2, a / 2) for i in (0, 1) for j in (0, 1)]
            continue
        I.update({r["id"]: (*(r.get("computed_geometry") or r["geometry"])["coordinates"], bool(r.get("is_pano"))) for r in R})
    return list(I.values())


def build(W, P, inside, lat):
    """-> (stretches whose middle is inside, their junctions). Covered: three round photos within 9 m, else three others within 12 m."""
    kx, ky = scale(lat)
    m = lambda p: (p[0] * kx, p[1] * ky)  # noqa: E731
    G = collections.defaultdict(list)
    for lo, la, r in P:
        x, y = m((lo, la))
        G[int(x // 12), int(y // 12)].append((x, y, r))
    use = collections.Counter(p for *_, L in W for p in L)
    S, J = [], set()
    for way, name, kind, L in W:
        cut = [0] + [i for i in range(1, len(L) - 1) if use[L[i]] > 1] + [len(L) - 1]
        for i, j in zip(cut, cut[1:]):
            long = rnd = flat = 0.
            D = [m(p) for p in L[i:j + 1]]
            for a, b in zip(D, D[1:]):
                d = math.dist(a, b)
                long += d
                n = max(1, round(d / 5))
                for k in range(n):
                    q = (a[0] + (b[0] - a[0]) * (k + .5) / n, a[1] + (b[1] - a[1]) * (k + .5) / n)
                    near = [r for u in (-1, 0, 1) for v in (-1, 0, 1) for r in G.get((int(q[0] // 12) + u, int(q[1] // 12) + v), ())]
                    if sum(r[2] and math.dist(r[:2], q) < 9 for r in near) >= 3:
                        rnd += d / n
                    elif sum(not r[2] and math.dist(r[:2], q) < 12 for r in near) >= 3:
                        flat += d / n
            half = 0.
            for a, b in zip(D, D[1:]):  # the middle by length: a long straight way has few points
                d = math.dist(a, b)
                if half + d >= long / 2:
                    t = (long / 2 - half) / (d or 1)
                    mid = ((a[0] + (b[0] - a[0]) * t) / kx, (a[1] + (b[1] - a[1]) * t) / ky)
                    break
                half += d
            if long and inside(*mid):
                S.append(dict(id=f"{way}:{i}-{j}", way=way, i0=i, i1=j, name=name, kind=kind, m=round(long, 1), round=round(rnd, 1), flat=round(flat, 1), karta=0., ends=[list(L[i]), list(L[j])], via=[list(p) for p in L[i + 1:j]]))
                J |= {p for p in (L[i], L[j]) if use[p] > 1}
    return S, J


def join(J, cid, S, points, own):
    """The new square into the list: neighbours and who owns a shared junction, both ways."""
    city = cid.split("-")[0]
    old = {tuple(j["at"]): j for j in J["junctions"]}
    C = {c["id"]: c for c in J["clusters"] if c["id"].startswith(city + "-")}
    total = lambda k: round(sum(s[k] for s in S))  # noqa: E731
    i, j = (int(n) - MIDDLE for n in cid.split("-")[1:])
    c = dict(id=cid, m=total("m"), round=total("round"), flat=total("flat"), karta=0, dist=round(math.hypot(i, j) * SQUARE), neighbours=[], shared=[], stretches=S)
    for p in sorted(points):
        q = old.setdefault(p, dict(at=list(p), owner=cid, clusters=[]))
        q["clusters"] = sorted({*q["clusters"], cid})
        q["owner"] = own(p) if own(p) in q["clusters"] else q["clusters"][0]
        for k in q["clusters"]:
            if k != cid and k in C:
                c["neighbours"] = sorted({*c["neighbours"], k})
                C[k]["neighbours"] = sorted({*C[k]["neighbours"], cid})
                C[k]["shared"] = sorted({tuple(x) for x in C[k]["shared"]} | {p})
                c["shared"].append(list(p))
    J["clusters"].append(c)
    J["junctions"] = [old[k] for k in sorted(old)]
    return c


def text(J):
    """As the list has always been written: a line for each area, stretch and junction, so that git joins two people's additions."""
    d = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))  # noqa: E731
    C = ",\n".join(d({k: v for k, v in c.items() if k != "stretches"})[:-1] + ',"stretches":[\n' + ",\n".join(map(d, c["stretches"])) + "\n]}" for c in J["clusters"])
    head = {k: v for k, v in J.items() if k not in ("clusters", "junctions")}
    return d(head)[:-1] + ',"clusters":[\n' + C + '\n],"junctions":[\n' + ",\n".join(map(d, J["junctions"])) + "\n]}\n"


def main(a):
    add = "--add" in a
    a = [x for x in a if x != "--add"]
    if len(a) != 3 or not re.fullmatch(r"[a-z]{2,5}", a[0]):
        print(__doc__)
        return 2
    city, lat, lon = a[0], float(a[1]), float(a[2])
    f = HERE / "clusters.json"
    J = json.loads(f.read_text(encoding="utf-8"))
    g = grid(J, city, lat, lon)
    cid = square(g, city, lon, lat)
    if any(c["id"] == cid for c in J["clusters"]):
        print(f"{cid} is on the list already: python3 -m pipeline street list area {cid}")
        return 1
    if not KEY.exists():
        print("The photo cover needs the person's Mapillary key: python3 -m pipeline street setup --key")
        return 2
    S, points = build(ways(box(g, cid, 60)), photos(box(g, cid, 60)), lambda lo, la: square(g, city, lo, la) == cid, g[2])
    good = [s for s in S if rules.measurable(s)]
    print(f"{cid}: {len(S)} stretches, {sum(s['m'] for s in S):.0f} m; can be measured (360-degree photos on half of the stretch): {len(good)} stretches, {sum(s['m'] for s in good):.0f} m")
    for n in sorted({s["name"] or "(no name)" for s in good}):
        print(f"  {n}: {sum(s['m'] for s in good if (s['name'] or '(no name)') == n):.0f} m")
    if not S or not good:
        print("Nothing here can be measured yet: not added.")
        return 1
    if add:
        join(J, cid, S, points, lambda p: square(g, city, *p))
        f.write_text(text(J), encoding="utf-8")
        print(f"added to {f.relative_to(ROOT)}. Then: python3 -m pipeline street list area {cid}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
