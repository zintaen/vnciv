"""street news [AREA] [--no-net] : what may have changed on the built streets since somebody last looked: newer photos (Mapillary with the key of this computer,
KartaView without one), the map (OpenStreetMap that day against today) and large works (works.json). One list, street by street, in Vietnamese as the
owner reads it; also web/dev/street_news.json for the page "Phố" of the asset manager. Only small requests, and no data is ever changed.
A street is held against its SOURCES, never against the built squares: a square built again from the same map says nothing new."""
import datetime as dt
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from . import works
from .check import CLUSTER, DATA, NOTES, ROOT, lonlat
from .machine import KEY
from .measure.metres import scale

OUT = ROOT / "web/dev/street_news.json"
NEAR, SIDE = 25, 30  # m from the axis: a photo that shows the street; a house or road that belongs to it
MOVED = 1.0  # m; an outline that moved less is the same one
TAGS = ("highway", "name", "oneway", "lanes", "maxspeed", "surface", "bridge", "tunnel", "building", "building:levels", "height", "natural", "construction", "sidewalk")
VI = {"building": "nhà", "highway": "đường", "natural": "cây", "crossing": "vạch qua đường"}
HOSTS = {"overpass-api.de", "api.kartaview.org", "graph.mapillary.com"}


class Stop(Exception):
    """A source said no: nothing more is asked of it this time."""


def get(url, data=None, head=()):
    assert urllib.parse.urlsplit(url).hostname in HOSTS
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers={"User-Agent": "generic-client/1.0", **dict(head)}), timeout=90) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as x:
            if x.code in (401, 403, 429):
                raise Stop(f"{urllib.parse.urlsplit(url).hostname} says {x.code}") from None
            err = f"HTTP {x.code}"
        except (OSError, ValueError) as x:
            err = type(x).__name__  # (never the address: it may be signed)
        time.sleep(5 * (k + 1))
    raise Stop(f"{urllib.parse.urlsplit(url).hostname}: {err}")


def flat(D):
    """-> f(lon, lat) = (m along the street, m to the left of it, m off its line)"""
    x0, y0 = D["axis"][0]
    kx, ky = scale(y0)
    P = [((x - x0) * kx, (y - y0) * ky) for x, y in D["axis"]]

    def ao(lon, lat):
        p, best, s = ((lon - x0) * kx, (lat - y0) * ky), None, 0
        for (ax, ay), (bx, by) in zip(P, P[1:]):
            dx, dy = bx - ax, by - ay
            n = math.hypot(dx, dy) or 1e-9
            t = max(0, min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / n ** 2))
            r = math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy)
            if best is None or r < best[2]:
                best = (s + t * n, (dx * (p[1] - ay) - dy * (p[0] - ax)) / n, r)
            s += n
        return best
    return ao


def box(D, m):
    kx, ky = scale(D["axis"][0][1])
    X, Y = zip(*D["axis"])
    return min(Y) - m / ky, min(X) - m / kx, max(Y) + m / ky, max(X) + m / kx  # south, west, north, east


def row(what, a0, a1, why, text, **k):
    return dict(what=what, a0=round(max(0, a0)), a1=round(max(0, a1)), why=why, text=text, **k)


def day(d):
    return "/".join(reversed(d.split("-")))


def photos(D, L, src):
    """New photos [{id, day, lon, lat, pano}] as one row: how many, where, the newest day and a photo of it"""
    ao, V = flat(D), []
    for p in L:
        a, _, r = ao(p["lon"], p["lat"])
        if r <= NEAR and 0 < a < D["length"]:  # (past the ends they show the junction only)
            V.append((p["day"], a, p))
    if not V:
        return []
    d, _, p = max(V, key=lambda q: (q[0], q[2]["pano"]))
    days, n = len({q[0] for q in V}), sum(bool(q[2]["pano"]) for q in V)
    return [row("photo", min(q[1] for q in V), max(q[1] for q in V), src, f"{len(V)} ảnh mới" + (f" ({n} ảnh tròn)" if n else "") + (f" của {days} ngày chụp, mới nhất ngày {day(d)}" if days > 1 else f" ngày {day(d)}"), day=d, photo=p["id"], n=len(V))]


def mapillary(D, since):
    s, w, n, e = box(D, NEAR)
    tok, L = KEY.read_text().strip(), []
    side = math.ceil(max(n - s, e - w) / .0009)  # (their server answers small boxes only)
    for i in range(side):
        for j in range(side):
            b = [w + (e - w) * i / side, s + (n - s) * j / side, w + (e - w) * (i + 1) / side, s + (n - s) * (j + 1) / side]
            r = get("https://graph.mapillary.com/images?fields=id,captured_at,computed_geometry,geometry,is_pano,computed_compass_angle&limit=2000&start_captured_at=" + since + "T23:59:59Z&bbox=" + ",".join(f"{v:.7f}" for v in b), head={"Authorization": "OAuth " + tok})
            for p in r.get("data") or []:
                g = (p.get("computed_geometry") or p.get("geometry") or {}).get("coordinates")
                if g and p.get("captured_at"):
                    L.append(dict(id=p["id"], day=str(dt.datetime.fromtimestamp(p["captured_at"] / 1000, dt.timezone(dt.timedelta(hours=7))).date()), lon=g[0], lat=g[1], pano=bool(p.get("is_pano")), compass=p.get("computed_compass_angle")))
    return [p for p in {p["id"]: p for p in L}.values() if p["day"] > since]


def kartaview(D, since):
    """By the day it was put up as well: a photo often comes a year after it was taken (Mapillary does not say that day)"""
    L = {}
    for i in range(int(D["length"] // 80) + 1):
        x, y = lonlat(D, min(40 + 80 * i, D["length"]), 0)
        for page in range(1, 20):
            r = get(f"https://api.kartaview.org/2.0/photo/?lat={y:.6f}&lng={x:.6f}&radius=50&itemsPerPage=150&page={page}")
            if (r.get("status") or {}).get("apiCode") != 600:  # (it says no with a friendly 200)
                raise Stop(f"api.kartaview.org: {(r.get('status') or {}).get('apiMessage')}")
            for p in r["result"]["data"]:
                shot, put = (str(p.get(k) or "")[:10] for k in ("shotDate", "dateAdded"))
                if max(shot, put) > since and shot > "2000":
                    L[p["id"]] = dict(id=f"karta-{p['id']}", day=shot, lon=float(p["lng"]), lat=float(p["lat"]), pano="360" in str(p.get("fieldOfView") or ""), compass=float(p.get("heading") or 0), url=p.get("imageProcUrl"), seq=f"karta-{p.get('sequenceId')}")
            time.sleep(.5)
            if not r["result"].get("hasMoreData"):
                break
    return list(L.values())


def osm(D, since):
    """-> the map's objects around the street that day and today"""
    b = ",".join(f"{v:.6f}" for v in box(D, SIDE + 5))
    q = f'(way["highway"]({b});way["building"]({b});node["natural"="tree"]({b});node["highway"]({b}););out tags geom;'
    R = []
    for old in (f'[date:"{since}T00:00:00Z"]', ""):
        R.append(get("https://overpass-api.de/api/interpreter", urllib.parse.urlencode({"data": f"[out:json][timeout:60]{old};{q}"}).encode())["elements"])
        time.sleep(3)
    return R


def changes(D, old, new):
    """What the map says today and did not say then, as rows; only what lies at the street."""
    ao, L = flat(D), D["length"]

    def points(e):
        """its corners in metres, every 5 m of its lines"""
        G = [(g["lon"], g["lat"]) for g in e.get("geometry") or [e] if g]
        P = []
        for p, q in zip(G, G[1:] or G):
            n = max(1, math.ceil(math.dist(ao(*p)[:2], ao(*q)[:2]) / 5))
            P += [ao(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n) for i in range(n)]
        P.append(ao(*G[-1]))
        return [p for p in P if p[2] <= (SIDE if 0 < p[0] < L else SIDE / 3)]  # (past the ends only what touches the street)

    O, N = ({(e["type"], e["id"]): e for e in E} for E in (old, new))
    lines = [[(e, v) for e in E.values() if "highway" in e["tags"] and e["type"] == "way" and (v := points(e))] for E in (O, N)]

    def cut_anew(e, P, other):
        """A road cut into other pieces gets other ids: did ways that say the same lie all along it at the other time?"""
        L = [v for w, v in other if all(w["tags"].get(x) == e["tags"].get(x) for x in TAGS)]
        return "highway" in e["tags"] and e["type"] == "way" and bool(L) and all(min(seg(p, u, w) for v in L for u, w in zip(v, v[1:] or v)) <= MOVED for p in P)
    R = []
    for k in O.keys() | N.keys():
        o, n = O.get(k), N.get(k)
        a, b = (e and points(e) for e in (o, n))
        if not a and not b or not a and cut_anew(n, b, lines[0]) or not b and cut_anew(o, a, lines[1]):
            continue
        t = {**(o or n)["tags"], **(n or {}).get("tags", {})}
        kind = next((x for x in ("building", "highway", "natural") if x in t), "highway")
        name = VI["crossing"] if t.get("highway") == "crossing" else VI[kind]
        name += f" {t['name']}" if t.get("name") else ""
        d = [f"{x}: {o['tags'].get(x, 'không')} → {n['tags'].get(x, 'không')}" for x in TAGS if o and n and o["tags"].get(x) != n["tags"].get(x)]
        far = max((min(math.dist(p[:2], q[:2]) for q in v) for u, v in ((a, b), (b, a)) for p in u), default=0) if a and b else 0
        # (points stand every 5 m: along a straight line that was only cut anew the nearest one lies up to 2.5 m off, so lines are held against lines)
        if far > MOVED:
            far = max(max(min(seg(p, u, w) for u, w in zip(v, v[1:] or v)) for p in s) for s, v in ((a, b), (b, a)))
        text = f"bản đồ có thêm {name}" if not a else f"bản đồ đã bỏ {name}" if not b else f"{name} đổi hình, lệch tới {far:.1f} m".replace(".", ",") if far > MOVED else f"{name} đổi ghi chú ({'; '.join(d)})" if d else None
        if text:
            P = (a or []) + (b or [])
            R.append(row("building" if kind == "building" else "road" if k[0] == "way" else "object", min(p[0] for p in P), max(p[0] for p in P), "OpenStreetMap", text, osm=f"{k[0]}/{k[1]}", side="left" if sum(p[1] for p in P) > 0 else "right"))
    return sorted(R, key=lambda r: (r["a0"], r["osm"]))


def seg(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy or 1)))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def big(D, W=None):
    W = works.load() if W is None else W
    R = [row("work", a0, a1, w["source"], f"{w['name']}: {'thông, mở' if d == w.get('opened') else 'bắt đầu làm'} ngày {day(d)}, phố chưa ghi", day=d, work=w["id"], **({"side": s} if s else {})) for w, d, a0, a1, s in works.lacking(D, W)]
    return R + [row("planned", a0, a1, w["source"], f"{w['name']}: mới có kế hoạch, chưa đổi gì", work=w["id"]) for w in W if w["state"] == "planned" for a0, a1, _ in works.touched(D, w)]


def base():
    """The days of the open sources the squares of the game are built from, as web/data/sources.json has them"""
    S = {s["id"]: json.dumps(s) for s in json.loads((ROOT / "web/data/sources.json").read_text())}
    m = re.search(r"vietnam-(\d\d)(\d\d)(\d\d)", S.get("h3_osm_vietnam", ""))
    ms, h = re.search(r"\d{4}-\d\d-\d\d", S.get("h3_ms_buildings", "")), re.search(r"epoch (\d+) June (\d{4})", S.get("game_google_heights", ""))
    L = ROOT / "web/data/game/level.json"
    day0 = json.loads(L.read_text())["base"]["osm"] if L.exists() else "20{}-{}-{}".format(*m.groups()) if m else None  # (what the published squares were built from)
    return {"OpenStreetMap": day0, "Microsoft": ms and ms.group(), "Google Open Buildings": h and f"{h.group(2)}-06-{h.group(1)}"}


def built():
    """[(id, street)] of every measured street"""
    d, R = ROOT / DATA, []
    for f in sorted([*d.glob("*.json"), *d.glob("*-*-*/*.json")]):
        if f.name not in NOTES and "--" not in f.name and isinstance(D := json.loads(f.read_text()), dict) and D.get("axis") and D.get("length"):
            R.append((str(f.relative_to(d).with_suffix("")), D))
    return R


def since(D, src):
    """-> (days it was last looked at {photos, osm}, was it guessed). An old street without `looked`: its newest photo, and the map the squares come from."""
    L = D.get("looked")
    if isinstance(L, dict) and L.get("photos") and L.get("osm"):
        return L, False
    from .dated import photo_days
    newest = max([*photo_days(D).values(), str(D.get("measured") or "")])
    return {"photos": newest if re.fullmatch(r"20\d\d-\d\d-\d\d", newest) else "2023-01-01", "osm": src or "2026-11-27"}, True


def main(a):
    c = next((x for x in a if not x.startswith("-")), "")
    if c and not CLUSTER.match(c) and c not in dict(built()):
        print(__doc__)
        return 2
    B, S, off = base(), [], {}
    if not KEY.exists():
        off["Mapillary"] = "không có khóa trên máy này, phần này chỉ chạy ở máy có khóa"
    for sid, D in built():
        if c and not (sid == c or sid.startswith(c + "/")):
            continue
        day0, guess = since(D, B["OpenStreetMap"])
        R = big(D)
        for name, f in (("Mapillary", lambda: photos(D, mapillary(D, day0["photos"]), "Mapillary")), ("KartaView", lambda: photos(D, kartaview(D, day0["photos"]), "KartaView")), ("OpenStreetMap", lambda: changes(D, *osm(D, day0["osm"])))):
            if name in off or "--no-net" in a:
                continue
            try:
                R += f()
            except Stop as x:
                off[name] = f"dừng, chưa xem hết: {x}"
        S.append(dict(id=sid, name=D["name"], since=day0, guessed=guess, rows=R))
    doc = dict(day=str(dt.date.today()), base=B, skipped=off, streets=S)
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    print(text(doc))
    return 0


def text(doc):
    L = [f"# Phố có gì mới, xem ngày {day(doc['day'])}", ""]
    L += [f"- Chưa xem {k}: {v}." for k, v in doc["skipped"].items()]
    L += [f"- Nền của các ô trong game: {', '.join(f'{k} {day(v)}' for k, v in doc['base'].items() if v)}. Dựng lại ô từ cùng nguồn không tính là phố đã đổi."]
    for s in doc["streets"]:
        L += ["", f"## {s['name']} ({s['id']})", f"Lần xem trước: ảnh {day(s['since']['photos'])}, bản đồ {day(s['since']['osm'])}" + (" (phố cũ chưa ghi ngày xem, lấy ngày ảnh mới nhất)" if s["guessed"] else "") + "."]
        L += [f"- {r['a0']} đến {r['a1']} m{', bên ' + ('trái' if r['side'] == 'left' else 'phải') if r.get('side') else ''}: {r['text']}. Nguồn: {r['why']}" + (f", {r.get('photo') or r.get('osm')}" if r.get("photo") or r.get("osm") else "") for r in s["rows"]] or ["- Không có gì mới."]
        if any(r["what"] != "planned" for r in s["rows"]):
            L.append(f"  Cập nhật: python3 -m pipeline street update {s['id'].replace('/', ' ')}")
    return "\n".join(L)
