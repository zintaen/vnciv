"""Where do Microsoft's building outlines stand beside OpenStreetMap's? They jump by up to 16 m at the edges of the pictures they were drawn from.

  uv run --no-project --with numpy --with rasterio --with pyproj python -m pipeline.street.measure.sheets OUT.json W S E N [STEP=0.02] --ms DIR --osm osm.sqlite --tiles 31.json,37.json [--near OLD.json]
Squares of 0.005 degrees, one every STEP. In each one the outlines are laid on Google's Open Buildings raster of buildings of 2023
(CC BY 4.0, read by windows from its public bucket) and moved until they fit best; OSM's buildings likewise, because the raster
has an offset of its own. Row: [lon, lat, east, north, fit, fit where they stand, outlines, OSM buildings]; east, north = metres
Microsoft lies from OSM, so subtract them. --near: only squares beside two old ones that differ by more than 3 m."""
import gzip
import json
import math
import sqlite3
import struct
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

SIDE, RIM, URL = .005, 24, "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/"


def fit(mask, height, rim=RIM):
    """How far (east, north, pixels) the mask must move to lie on the heights; the fit there and where it stands."""
    h, w = mask.shape
    A = height.astype(float)
    m = mask - mask.mean()
    F = np.fft.rfft2(A)
    C = np.fft.irfft2(F * np.conj(np.fft.rfft2(m, A.shape)), A.shape)[:2 * rim + 1, :2 * rim + 1]
    one = np.conj(np.fft.rfft2(np.ones_like(m), A.shape))
    s1 = np.fft.irfft2(F * one, A.shape)[:2 * rim + 1, :2 * rim + 1]
    s2 = np.fft.irfft2(np.fft.rfft2(A * A) * one, A.shape)[:2 * rim + 1, :2 * rim + 1]
    C = C / (np.sqrt(np.maximum(s2 / m.size - (s1 / m.size) ** 2, 1e-6)) * m.std() * m.size + 1e-9)
    j, i = np.unravel_index(C.argmax(), C.shape)
    if not (0 < i < 2 * rim and 0 < j < 2 * rim):
        return None
    p = lambda a, b, c: .5 * (a - c) / (a - 2 * b + c)
    return i - rim + p(*C[j, i - 1:i + 2]), rim - j - p(*C[j - 1:j + 2, i]), float(C[j, i]), float(C[rim, rim])


def quadkeys(b):
    f = lambda lo, la, z=9: (int((lo + 180) / 360 * 2 ** z), int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * 2 ** z))
    (x0, y1), (x1, y0) = f(b[0], b[1]), f(b[2], b[3])
    return ["".join(str((x >> i & 1) + 2 * (y >> i & 1)) for i in range(8, -1, -1)) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]


def main(a):
    from pyproj import Transformer
    import rasterio
    from rasterio.features import rasterize
    from rasterio.windows import from_bounds
    opt = {k: a.pop(a.index(k) + 1) for k in ("--ms", "--osm", "--tiles", "--near") if k in a}
    a = [x for x in a if not x.startswith("--")]
    out, box, step = Path(a[0]), tuple(map(float, a[1:5])), float(a[5]) if len(a) > 5 else .02
    want = {(round(box[0] + i * step, 4), round(box[1] + j * step, 4)) for i in range(int((box[2] - box[0]) / step) + 1) for j in range(int((box[3] - box[1]) / step) + 1)}
    if "--near" in opt:
        O = [r for r in json.loads(Path(opt["--near"]).read_text())["squares"]]
        L = {(round(r[0], 4), round(r[1], 4)): r for r in O}
        old = 2 * step
        keep = set()
        for (x, y), r in L.items():
            for dx, dy in ((old, 0), (0, old), (old, old), (old, -old)):
                q = L.get((round(x + dx, 4), round(y + dy, 4)))
                if q and math.hypot(q[2] - r[2], q[3] - r[3]) > 3:
                    keep |= {w for w in want if min(x, x + dx) - 1e-6 <= w[0] <= max(x, x + dx) + 1e-6 and min(y, y + dy) - 1e-6 <= w[1] <= max(y, y + dy) + 1e-6}
        want = keep - set(L)
    cell = lambda lo, la: next((w for w in ((round(box[0] + math.floor((lo - box[0] + 1e-9) / step) * step, 4), round(box[1] + math.floor((la - box[1] + 1e-9) / step) * step, 4)),) if w in want and lo - w[0] < SIDE and la - w[1] < SIDE), None)
    MS, OS = {}, {}
    for q in quadkeys(box):
        f = Path(opt["--ms"]) / f"vn_{q}.csv.gz"
        if f.exists():
            for l in gzip.open(f, "rt"):
                i = l.find("[[[") + 3
                p = l[i:l.find("]", i)].split(",")
                c = cell(float(p[0]), float(p[1]))
                if c:
                    MS.setdefault(c, []).append(json.loads(l[i - 2:l.find("]]", i) + 2]))
    con = sqlite3.connect(f"file:{opt['--osm']}?mode=ro", uri=True)
    for c in list(MS):
        if len(MS[c]) < 40:
            del MS[c]
            continue
        for g, in con.execute("select geom from feat where lon between ? and ? and lat between ? and ? and fam='building'", (c[0] - .001, c[0] + SIDE + .001, c[1] - .001, c[1] + SIDE + .001)):
            if g and struct.unpack_from("<I", g, 0)[0] in (1, 2):
                k = struct.unpack_from("<I", g, 4)[0]
                v = struct.unpack_from(f"<{2 * k}i", g, 8)
                if k > 3:
                    OS.setdefault(c, []).append([(v[2 * i] / 1e7, v[2 * i + 1] / 1e7) for i in range(k)])
    T = []
    for f in opt["--tiles"].split(","):
        d = json.loads(Path(f).read_text())
        zone = int(d["name"].split("EPSG_")[1][:5])
        for t in d["tilesets"]:
            for s in t["sources"]:
                A, D = s["affineTransform"], s["dimensions"]
                T.append((zone, A["translateX"], A["translateY"], A["translateX"] + D["width"] * A["scaleX"], A["translateY"] + D["height"] * A["scaleY"], d["uriPrefix"].rsplit("/", 1)[1] + s["uris"][0]))
    P = {z: Transformer.from_crs(4326, z, always_xy=True) for z in {t[0] for t in T}}
    print(len(MS), "squares with 40 outlines or more", flush=True)
    done = []

    def one(c):
        zone = 32648 if c[0] < 108 else 32649
        t = P[zone]
        x, y = t.transform(c[0] + SIDE / 2, c[1] + SIDE / 2)
        R = 280
        got = None
        for z, x0, y0, x1, y1, u in T:
            if z == zone and x0 <= x - R - RIM and x1 >= x + R + RIM and y0 >= y + R + RIM and y1 <= y - R - RIM:
                try:
                    with rasterio.Env(GDAL_HTTP_USERAGENT="generic-client/1.0", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY=3, GDAL_HTTP_RETRY_DELAY=2), rasterio.open(URL + u) as r:
                        X, Y = round(x), round(y)
                        got = r.read(3, window=from_bounds(X - R - RIM, Y - R - RIM, X + R + RIM, Y + R + RIM, r.transform), out_shape=(2 * (R + RIM), 2 * (R + RIM)))
                except rasterio.errors.RasterioError as e:
                    return c, str(e)[:80]
                if got.std() > 1e-3:
                    break
        if got is None or got.std() <= 1e-3:
            return c, "no raster"
        res = []
        for B in (MS[c], OS.get(c, [])):
            S = []
            for r in B:
                q = list(zip(*t.transform([p[0] for p in r], [p[1] for p in r])))
                S.append(({"type": "Polygon", "coordinates": [q]}, 1))
            if len(S) < 25:
                res.append(None)
                continue
            m = rasterize(S, out_shape=(2 * R, 2 * R), transform=rasterio.transform.from_origin(X - R, Y + R, 1, 1), dtype="uint8").astype(float)
            res.append(fit(m, got) if .02 < m.mean() < .95 else None)
        return c, res

    with ThreadPoolExecutor(8) as ex:
        for c, r in ex.map(one, sorted(MS)):
            if isinstance(r, str):
                print(c, r, flush=True)
            else:
                done.append((c, *r))
    own = [o[:2] for _, m, o in done if o and o[2] > .3]
    base = [float(np.median([q[i] for q in own])) for i in (0, 1)] if own else [-1., 4.]
    rows = []
    for c, m, o in done:
        if m:
            b = o[:2] if o and o[2] > .4 and math.dist(o[:2], base) < 3 else base
            rows.append([*c, round(b[0] - m[0], 1), round(b[1] - m[1], 1), round(m[2], 2), round(m[3], 2), len(MS[c]), len(OS.get(c, []))])
    out.write_text(json.dumps({"raster_from_osm": [round(v, 2) for v in base], "raster_from_osm_squares": len(own), "raster_spread": [[round(float(v), 2) for v in np.percentile([q[i] for q in own], [10, 25, 75, 90])] for i in (0, 1)] if own else None, "side": SIDE, "step": step, "squares": rows}))
    print(len(rows), "squares; raster from OSM", base, len(own))


def demo():
    r = np.random.default_rng(0)
    big = np.kron(r.random((38, 38)) > .6, np.ones((16, 16))).astype(float)
    big = big[:560 + 2 * RIM, :560 + 2 * RIM]
    m = big[RIM - 7:RIM - 7 + 560, RIM + 5:RIM + 5 + 560]  # stands 5 west... so must go 5 east, 7 north
    e, n, f, _ = fit(m, big)
    assert abs(e - 5) < .3 and abs(n - 7) < .3 and f > .99, (e, n, f)
    assert quadkeys((106.70, 10.77, 106.701, 10.771)) == ["132230111"]


if __name__ == "__main__":
    demo() if len(sys.argv) < 2 else main(sys.argv[1:])
