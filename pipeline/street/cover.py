"""Has the street enough 360-degree photos to be measured? Asked before anything is claimed or downloaded: no key, no net, no account.

    python3 -m pipeline street photos TOWN [STREET]      python3 -m pipeline street photos Huế "Lê Lợi"
    python3 -m pipeline street photos LAT LON            round a point

It answers from cover.json: the middles of the game's cities (5 km square), read on the day in `made`. For any other place, or anew: street area CITY LAT LON (wants the
person's Mapillary key). A main developer makes the table again, one tile after the other, each kept in FOLDER:
    uv run --no-project --with mapbox-vector-tile python -m pipeline.street.cover --make OSM.sqlite FOLDER"""
import collections
import json
import math
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from pathlib import Path

from ..model_gate import shut
from .area import ROADS, SINCE, UA, build, square
from .measure.metres import scale
from .plan import HERE, ROOT

FILE, HALF, LEAST, N = HERE / "cover.json", 2500, 30, 2 ** 14
fold = lambda s: re.sub(r"[^a-z0-9]+", " ", "".join(c for c in unicodedata.normalize("NFD", s.lower().replace("đ", "d")) if not unicodedata.combining(c))).strip()  # noqa: E731
metres = lambda m: f"{m / 1000:.1f} km".replace(".", ",") if m >= 1000 else f"{m:.0f} m"  # noqa: E731
OWN = """Muốn đo được ở đây thì cần có người chụp trước. Bạn có thể tự chụp, tùy bạn:
  1. Mượn hoặc mua một máy ảnh 360 độ (loại nhỏ gắn trên gậy hay trên mũ bảo hiểm là đủ), đi dọc phố, cứ 2 đến 3 m chụp một tấm, có định vị GPS.
  2. Tải ảnh lên https://www.mapillary.com bằng tài khoản của chính bạn. Ảnh đứng tên bạn và ai cũng dùng được (giấy phép CC BY-SA); Mapillary tự làm mờ mặt người, biển số.
  3. Vài ngày sau, khi Mapillary xử lý xong: python3 -m pipeline street area {code} {lat} {lon}
Chụp ngoài đường công cộng, đừng vừa lái xe vừa bấm máy."""
ELSE = lambda: f"Trong lúc đó bạn làm thử được mẫu tập, vài phút: python3 tools/blender/example_post.py\nMẫu vật. {no}" if (no := shut()) else "Trong lúc đó có việc khác không cần ảnh phố: dựng một đồ vật, cây, ngôi nhà hay chiếc xe. Xem việc còn trống: python3 -m pipeline catalogue free"  # noqa: E731


def codes(C):
    """The first part of an area's number for each city: five letters at most, no two alike"""
    R = {}
    for c in C:
        k = c["id"].replace("-", "")[:5]
        while k in R:
            k = k[:-1] + chr(ord(k[-1]) % 26 + 97)  # (another last letter)
        R[k] = c
    return R


def say(P, rows, head):
    print(head)
    for cid, m, names, *_ in rows:
        print(f"  {cid:12}{metres(m):>8}  {', '.join(names) or '(đường không tên)'}")
    print("Đứng tên một khu: python3 -m pipeline street claim MÃ-KHU. Khu chưa có trong danh sách thì lệnh đó chỉ cách nhờ thêm.")


def main(a):
    if a[:1] == ["--make"]:
        return make(Path(a[1]), Path(a[2]))
    J = json.loads(FILE.read_text(encoding="utf-8"))
    P = J["places"]
    where = None
    if len(a) == 2 and all(re.fullmatch(r"-?\d+(\.\d+)?", x) for x in a):
        where = tuple(map(float, a))
        k = min(P, key=lambda k: math.dist(where, (P[k]["lat"], P[k]["lon"])))
        kx, ky = scale(where[0])
        far = lambda la, lo: math.hypot((la - where[0]) * ky, (lo - where[1]) * kx)  # noqa: E731
        away = max(abs(P[k]["lat"] - where[0]) * ky, abs(P[k]["lon"] - where[1]) * kx)
        if away > HALF:
            print(f"Chỗ này nằm ngoài các vùng đã xem sẵn (gần nhất: {P[k]['name']}, {metres(far(P[k]['lat'], P[k]['lon']))}). Xem tại chỗ: python3 -m pipeline street area {k} {where[0]} {where[1]} (cần khóa Mapillary, miễn phí).")
            return 1
    elif a:
        a = ["hcm" if fold(a[0]).replace(" ", "").replace(".", "") in ("tphcm", "saigon", "tpsaigon", "hochiminh") else a[0], *a[1:]]
        k = next((k for k in P if fold(a[0]) in (k, fold(P[k]["name"]))), None) or next((k for k in P if fold(a[0]) and fold(a[0]) in fold(P[k]["name"])), None)
        if not k:
            print(f"Chưa xem sẵn nơi tên \"{a[0]}\". Có sẵn: {', '.join(sorted(p['name'] for p in P.values()))}.\nNơi khác: python3 -m pipeline street area MÃ VĨ-ĐỘ KINH-ĐỘ (MÃ: hai tới năm chữ cái bạn đặt; cần khóa Mapillary, miễn phí).")
            return 1
    else:
        print(__doc__.split("\n\nIt answers")[0])
        return 2
    c, S = P[k], sorted(P[k]["squares"], key=lambda s: -s[1])
    town = f"{c['name']} (vùng giữa thành phố, {HALF * 2 // 1000} km mỗi chiều, xem ngày {J['made']})"
    want = fold(a[1]) if not where and len(a) > 1 else ""
    hit = [s for s in S if want and any(want in fold(n) for n in s[2])]
    if where:
        S.sort(key=lambda s: far(s[3], s[4]))
        hit = [s for s in S if far(s[3], s[4]) < 270]  # (a square of 380 m: its farthest corner)
    if hit:
        say(P, hit[:5], "CÓ đủ ảnh 360 độ để đo, ở những khu này:" if want else "CÓ đủ ảnh 360 độ để đo ngay quanh đây:")
        return 0
    if want or where:
        print(f"CHƯA đủ ảnh 360 độ để đo {'phố ' + chr(34) + a[1] + chr(34) if want else 'quanh chỗ này'}, tính trong {town}.")
    if S:
        say(P, S[:5], f"{'Gần đó nhất' if where else 'Trong ' + (c['name'] if want else town) + ' có'} {'' if where else metres(sum(s[1] for s in S)) + ' đường '}đo được, {'là' if where else 'nhiều nhất ở'}:")
    else:
        print(f"Cả {c['name'] if want or where else town} chưa có con phố nào đủ ảnh 360 độ để đo.")
        near = sorted((p for p in P.values() if p["squares"]), key=lambda p: math.dist((p["lat"], p["lon"]), (c["lat"], c["lon"])))[:3]
        print("Nơi gần nhất có: " + "; ".join(f"{p['name']} ({metres(sum(s[1] for s in p['squares']))} đường đo được)" for p in near) + ".")
    if want or where or not S:
        la, lo = where or (c["lat"], c["lon"])
        print(OWN.format(code=k, lat=round(la, 4), lon=round(lo, 4)))
        print(ELSE())
        return 1
    return 0


def tile(x, y, folder):
    """The photos of one map tile: [lon, lat, round?, when, direction, id]"""
    f = folder / f"{x}_{y}.json"
    if f.exists():
        return json.loads(f.read_text())
    import mapbox_vector_tile as mvt

    from .machine import KEY
    r = urllib.request.Request(f"https://tiles.mapillary.com/maps/vtp/mly1_public/2/14/{x}/{y}?access_token={KEY.read_text().strip()}", headers=UA)
    for wait in (5, 30, 120, 0):
        try:
            b = urllib.request.urlopen(r, timeout=90).read()
            break
        except (urllib.error.URLError, TimeoutError) as e:
            if getattr(e, "code", 0) == 404:  # nobody has photographed anything there
                b = b""
                break
            if not wait or getattr(e, "code", 500) in (400, 401, 403):
                raise SystemExit(f"Mapillary does not answer ({getattr(e, 'code', type(e).__name__)}): run it again later, it goes on where it stopped") from None
            time.sleep(wait)
    t = mvt.decode(b, default_options={"y_coord_down": True}).get("image", {"features": [], "extent": 4096})
    L = []
    for p in t["features"]:
        q, g = p["properties"], p["geometry"]["coordinates"]
        la = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + g[1] / t["extent"]) / N))))
        L.append([round((x + g[0] / t["extent"]) / N * 360 - 180, 7), round(la, 7), bool(q.get("is_pano")), q["captured_at"], q.get("compass_angle"), q["id"]])
    folder.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(L))
    time.sleep(.4)
    return L


def make(osm, folder):
    import sqlite3
    import struct
    C = codes(json.loads((ROOT / "web/data/game/manifest.json").read_text(encoding="utf-8"))["cities"])
    B, W = {}, {k: [] for k in C}
    for k, c in C.items():
        kx, ky = scale(c["lat"])
        B[k] = (c["lon"] - HALF / kx, c["lat"] - HALF / ky, c["lon"] + HALF / kx, c["lat"] + HALF / ky)
    for oid, lon, lat, geom, tags in sqlite3.connect(f"file:{osm}?mode=ro", uri=True).execute("select oid,lon,lat,geom,tags from feat where fam='road'"):
        for k, (w, s, e, n) in B.items():
            if geom and w - .02 < lon < e + .02 and s - .02 < lat < n + .02 and struct.unpack_from("<I", geom, 0)[0] == 1:
                t = json.loads(tags)
                if t.get("highway") in ROADS and t.get("area") != "yes":
                    m = struct.unpack_from("<I", geom, 4)[0]
                    v = struct.unpack_from(f"<{2 * m}i", geom, 8)
                    W[k].append((oid, t.get("name") or "", t["highway"], [(v[2 * i] / 1e7, v[2 * i + 1] / 1e7) for i in range(m)]))
    x_ = lambda lo: int((lo + 180) / 360 * N)  # noqa: E731
    y_ = lambda la: int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * N)  # noqa: E731
    new = time.mktime((SINCE, 1, 1, 0, 0, 0, 0, 0, 0)) * 1000
    P = {}
    for k, c in C.items():
        w, s, e, n = B[k]
        Q = [(q[0], q[1], q[2]) for x in range(x_(w), x_(e) + 1) for y in range(y_(n), y_(s) + 1) for q in tile(x, y, folder) if q[2] and q[3] >= new]
        g = (c["lon"], c["lat"], c["lat"]) if k != "hcm" else None
        P[k] = dict(name=c["name"], lat=c["lat"], lon=c["lon"], squares=squares(k, W[k], Q, B[k], g))
        print(f"{c['name']}: {sum(q[1] for q in P[k]['squares'])} m", flush=True)
    rows = ",\n".join(f'"{k}":' + json.dumps(p, ensure_ascii=False, separators=(",", ":")) for k, p in P.items())
    FILE.write_text('{"made":"' + time.strftime("%Y-%m-%d") + '","source":"OpenStreetMap (ODbL), photo cover from Mapillary","places":{\n' + rows + "\n}}\n", encoding="utf-8")
    return 0


def squares(k, W, photos, b, g=None):
    """[[area, metres that can be measured, streets with the longest first, lat, lon of a measured stretch]] of a city"""
    from .area import HCM
    from .rules import measurable
    w, s, e, n = b
    M = []  # the middle of each stretch, as build() asks for them
    S, _ = build(W, photos, lambda lo, la: w <= lo <= e and s <= la <= n and not M.append((lo, la)), (s + n) / 2)
    R = collections.defaultdict(list)
    for q, at in zip(S, M, strict=True):
        if measurable(q):
            R[square(g or HCM, k, *at)].append((q["m"], q["name"], at))
    out = []
    for cid, L in sorted(R.items()):
        m = collections.Counter()
        for d, name, _ in L:
            m[name] += d
        if sum(m.values()) >= LEAST:
            at = max(L)[2]
            out.append([cid, round(sum(m.values())), [x for x, _ in m.most_common() if x], round(at[1], 4), round(at[0], 4)])
    return out


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
