"""Mapillary traffic-sign detections → separate publicly downloadable ODbL 1.0 GeoJSON layer.

    uv run --group h3 python -m pipeline.build.mapillary_signs
        → web/data/game/mapillary-signs.json
    uv run --group h3 python -m pipeline.build.mapillary_signs facing [lon,lat,lon,lat]
        → data/raw/big/mapillary_facing/*.json, and `h` (whom the sign faces, compass degrees) in the shards
    uv run --group h3 python -m pipeline.build.mapillary_signs codes
        → in the shards the codes of classes that mapillary_classes.json has learnt since

Reads the cached Map Features API tile files in data/raw/big/mapillary_points/*.json (populated by
`pipeline.build.osm_full fetch_mapillary --cities hn,dn,hcm`), keeps traffic signs only, drops detections within 10 m
of an OpenStreetMap-mapped sign (OpenStreetMap wins) or in occupied Hoàng Sa (game_city.OCCUPIED), self-dedupes
same-kind detections within 4 m keeping the newest sighting, and writes a standalone ODbL 1.0 RFC 7946 FeatureCollection
for display alongside OpenStreetMap data.
"""
from __future__ import annotations

import datetime as dt
import gzip
import json
import math
import sqlite3
import unicodedata
from pathlib import Path

from ..fetch import ROOT
from .game_city import OCCUPIED
from .osm_full import MLY, STORE

OUT = ROOT / "web" / "data" / "game" / "mapillary-signs.json"
SHARDS_DIR = ROOT / "web" / "data" / "game" / "mapillary-signs"
MANIFEST = ROOT / "web" / "data" / "game" / "manifest.json"
M_PER_DEG_LAT = 111_320.0
CELL_DEG = 0.0002  # ~22 m spatial hash bucket
SHARD_THRESHOLD = 4000
MAX_SHARD_FEATS = 12000
MAX_SHARD_DEPTH = 11
VN_QUAD_BOUNDS = (102.0, 8.0, 118.0, 24.0)
WARN_BYTES = 20 * 1024 * 1024  # warn before approaching Cloudflare Workers' 25 MiB cap
_PRIMARY_CITIES = ("hn", "dn", "hcm")


def _nfc(s: str) -> str:
    return unicodedata.normalize("NFC", s)


CLASSES = json.loads((Path(__file__).parent / "mapillary_classes.json").read_text(encoding="utf-8"))["classes"]
_ARCH = {"regulatory": "prop.sign.prohibit", "warning": "prop.sign.warn", "information": "prop.sign.indicate",
         "complementary": "prop.sign.post_plate"}
_ARCH_OF_CODE = {"P": "prop.sign.prohibit", "DP": "prop.sign.prohibit", "W": "prop.sign.warn", "R": "prop.sign.mandatory",
                 "I": "prop.sign.indicate", "S": "prop.sign.post_plate", "H": "prop.sign.post_plate"}


def mapillary_to_qcvn(value: str) -> tuple[str | None, str] | None:
    """A Mapillary sign class -> (QCVN 41 code, or None where no code is certain; catalog archetype). None: not a sign."""
    if not isinstance(value, str):
        return None
    v = value.strip().lower()
    group = v.split("--")[0]
    if group not in _ARCH:
        return None
    code = CLASSES.get(v, [None])[0]
    if code is None:
        return (None, _ARCH[group])
    arch = {"P.102": "prop.sign.noentry", "R.122": "prop.sign.prohibit"}.get(code) or _ARCH_OF_CODE[code.split(".")[0]]
    return (code, arch)


def _dist_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    cos_lat = math.cos(math.radians((lat1 + lat2) * 0.5))
    return math.hypot((lon1 - lon2) * M_PER_DEG_LAT * cos_lat, (lat1 - lat2) * M_PER_DEG_LAT)


def _cell(lon: float, lat: float) -> tuple[int, int]:
    return (math.floor(lon / CELL_DEG), math.floor(lat / CELL_DEG))


def _is_occupied(lon: float, lat: float, cities_meta) -> bool:
    if OCCUPIED and 111.0 <= lon <= 113.0 and 15.5 <= lat <= 17.3:
        return True
    for c in cities_meta:
        if c.get("id") in OCCUPIED:
            b = c.get("bounds")
            if b and b[0] <= lon <= b[2] and b[1] <= lat <= b[3]:
                return True
    return False


def _seen_ms(val) -> float:
    if isinstance(val, (int, float)) and math.isfinite(val) and val > 0:
        return float(val) if val > 1e11 else float(val) * 1000.0
    if isinstance(val, str):
        s = val.strip()
        if s.isdigit():
            n = float(s)
            return n if n > 1e11 else n * 1000.0
        try:
            d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
            if d.tzinfo is None:
                d = d.replace(tzinfo=dt.timezone.utc)
            return d.timestamp() * 1000.0
        except ValueError:
            return 0.0
    return 0.0


def _format_seen(val) -> str | None:
    ms = _seen_ms(val)
    if ms <= 0:
        return None
    return dt.datetime.fromtimestamp(ms / 1000.0, tz=dt.timezone.utc).strftime("%Y-%m-%d")


def _city_for(lon: float, lat: float, cities_meta) -> str:
    if not cities_meta:
        return "vn"
    for c in cities_meta:
        b = c.get("bounds")
        if b and b[0] <= lon <= b[2] and b[1] <= lat <= b[3]:
            return str(c["id"])
    best_p = None
    best_pd = 60_000.0
    best_any = None
    best_d = 30_000.0
    for c in cities_meta:
        clon, clat = c.get("lon"), c.get("lat")
        if clon is None or clat is None:
            continue
        d = _dist_m(lon, lat, clon, clat)
        cid = str(c["id"])
        if cid in _PRIMARY_CITIES and d < best_pd:
            best_pd, best_p = d, cid
        elif d < best_d:
            best_d, best_any = d, cid
    return best_p or best_any or "vn"


def build_features(raw_rows, osm_signs=(), dedupe_osm_m: float = 10.0, dedupe_self_m: float = 4.0,
                   cities_meta=()) -> list[dict]:
    """Filter raw [[value, lon, lat, last_seen]] rows into deduplicated ODbL GeoJSON traffic-sign Features."""
    osm_grid: dict[tuple[int, int], list[tuple[float, float]]] = {}
    for pt in osm_signs:
        olon, olat = float(pt[0]), float(pt[1])
        osm_grid.setdefault(_cell(olon, olat), []).append((olon, olat))

    cands = []
    for r in raw_rows:
        if not r or len(r) < 3:
            continue
        val, lon_v, lat_v = r[0], r[1], r[2]
        seen_raw = r[3] if len(r) > 3 else None
        try:
            lon, lat = float(lon_v), float(lat_v)
        except (TypeError, ValueError):
            continue
        if not (math.isfinite(lon) and math.isfinite(lat)) or not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
            continue
        if _is_occupied(lon, lat, cities_meta):
            continue
        mapped = mapillary_to_qcvn(val)
        if not mapped:
            continue
        cx, cy = _cell(lon, lat)
        if any(_dist_m(lon, lat, ox, oy) <= dedupe_osm_m
               for dx in (-1, 0, 1) for dy in (-1, 0, 1)
               for ox, oy in osm_grid.get((cx + dx, cy + dy), ())):
            continue
        qcvn, arch = mapped
        cands.append((-_seen_ms(seen_raw), round(lon, 6), round(lat, 6), str(val).strip(),
                      lon, lat, qcvn, arch, seen_raw))

    cands.sort(key=lambda x: (x[0], x[1], x[2], x[3]))

    kept_grid: dict[tuple[int, int], list[tuple[float, float, str, str]]] = {}
    features = []
    for _, _, _, v, lon, lat, qcvn, arch, seen_raw in cands:
        cx, cy = _cell(lon, lat)
        if any(ka == arch and kq == (qcvn or v) and _dist_m(lon, lat, klon, klat) <= dedupe_self_m
               for dx in (-1, 0, 1) for dy in (-1, 0, 1)
               for klon, klat, ka, kq in kept_grid.get((cx + dx, cy + dy), ())):
            continue
        kept_grid.setdefault((cx, cy), []).append((lon, lat, arch, qcvn or v))
        city = _city_for(lon, lat, cities_meta)
        props = {
            **({"qcvn": _nfc(qcvn)} if qcvn else {}),  # (no code: the class has no certain one, "v" tells what was seen)
            "arch": _nfc(arch),
            "v": _nfc(v),
            "city": _nfc(city),
        }
        seen = _format_seen(seen_raw)
        if seen:
            props["seen"] = _nfc(seen)
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 7), round(lat, 7)]},
            "properties": props,
        })

    features.sort(key=lambda f: (
        f["properties"]["city"],
        f["geometry"]["coordinates"][0],
        f["geometry"]["coordinates"][1],
        f["properties"].get("qcvn", ""),
        f["properties"]["v"],
    ))
    return features


def load_osm_signs(store_path: Path = STORE) -> list[tuple[float, float]]:
    """Return all OSM traffic_sign node coordinates [(lon, lat), ...] from osm.sqlite, or [] when absent."""
    p = Path(store_path)
    if not p.exists():
        return []
    db = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    try:
        return [(float(lon), float(lat)) for lon, lat in db.execute("SELECT lon, lat FROM feat WHERE fam='sign'").fetchall()]
    finally:
        db.close()


def _load_raw_rows(raw_dir: Path) -> list:
    if not raw_dir.exists():
        return []
    rows = []
    for p in sorted(raw_dir.glob("*.json")):
        if p.name == "manifest.json":
            continue
        data = json.loads(p.read_text(encoding="utf-8"))
        if isinstance(data, list):
            rows.extend(data)
    return rows


def _split_quad(box, items, max_n=MAX_SHARD_FEATS, depth=0, max_depth=MAX_SHARD_DEPTH, path=""):
    """Deterministically partition features into spatial quadtree leaves bounded by <= max_n features."""
    if not items:
        return []
    if len(items) <= max_n or depth >= max_depth:
        lons = [f["geometry"]["coordinates"][0] for f in items]
        lats = [f["geometry"]["coordinates"][1] for f in items]
        tight = [round(min(lons), 5), round(min(lats), 5), round(max(lons), 5), round(max(lats), 5)]
        return [(f"q{path or '0'}", tight, items)]
    x0, y0, x1, y1 = box
    mx, my = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    qs = [
        ([], (x0, y0, mx, my), "0"),
        ([], (mx, y0, x1, my), "1"),
        ([], (x0, my, mx, y1), "2"),
        ([], (mx, my, x1, y1), "3"),
    ]
    for f in items:
        lon, lat = f["geometry"]["coordinates"]
        idx = (1 if lon >= mx else 0) + (2 if lat >= my else 0)
        qs[idx][0].append(f)
    out = []
    for sub, sb, ch in qs:
        if sub:
            out.extend(_split_quad(sb, sub, max_n=max_n, depth=depth + 1, max_depth=max_depth, path=path + ch))
    return out


def _atomic_write_bytes(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    tmp.write_bytes(data)
    tmp.replace(path)


def build(raw_dir: Path = MLY, out_path: Path = OUT, store_path: Path = STORE,
          manifest_path: Path = MANIFEST, shards_dir: Path | None = None,
          shard_threshold: int = SHARD_THRESHOLD) -> dict:
    """Build web/data/game/mapillary-signs.json (and .geojson.gz spatial shards when > shard_threshold)."""
    raw_dir, out_path = Path(raw_dir), Path(out_path)
    sdir = Path(shards_dir) if shards_dir is not None else out_path.with_suffix("")
    cities_meta = []
    if Path(manifest_path).exists():
        cities_meta = json.loads(Path(manifest_path).read_text(encoding="utf-8")).get("cities", [])
    raw_rows = _load_raw_rows(raw_dir)
    osm_signs = load_osm_signs(store_path) if raw_rows else ()
    features = build_features(raw_rows, osm_signs=osm_signs, cities_meta=cities_meta)
    cities = sorted({f["properties"]["city"] for f in features})
    built = dt.date.today().isoformat()
    common = {
        "type": "FeatureCollection",
        "version": 2,
        "built": built,
        "sources": ["mapillary_points"],
        "license": "ODbL 1.0",
        "license_url": "https://opendatacommons.org/licenses/odbl/1-0/",
        "attribution": "Traffic sign data: Mapillary",
        "mapillary_url": "https://www.mapillary.com",
        "note": _nfc(
            "Derived traffic-sign positions and types from the Mapillary Map Features API, published as a separate "
            "ODbL 1.0 layer under Mapillary's OpenStreetMap compatibility guidance (covers derived sign metadata only, "
            "not Mapillary photos or tiles). Displayed alongside OpenStreetMap data; OpenStreetMap-mapped signs win "
            "within 10 m."
        ),
    }

    if len(features) <= shard_threshold:
        if sdir.exists():
            for stale in sdir.glob("*.geojson.gz"):
                stale.unlink()
        doc = {**common, "cities": cities, "count": len(features), "features": features}
        raw_bytes = (json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")
        _atomic_write_bytes(out_path, raw_bytes)
        if len(raw_bytes) > WARN_BYTES:
            print(f"    WARNING: {out_path} is {len(raw_bytes) / (1 << 20):.1f} MiB (approaching 25 MiB Cloudflare limit)",
                  flush=True)
        print(f"    mapillary_signs: {len(features):,} signs across {cities or ['none']} → {out_path}", flush=True)
        return doc

    sdir.mkdir(parents=True, exist_ok=True)
    leaves = _split_quad(VN_QUAD_BOUNDS, features)
    keep_names = set()
    shards = []
    tot_gz = 0
    max_gz = 0
    for sid, bounds, lf in leaves:
        fname = f"{sid}.geojson.gz"
        keep_names.add(fname)
        sdoc = {
            **common,
            "shard": sid,
            "bounds": bounds,
            "count": len(lf),
            "features": lf,
        }
        sbytes = (json.dumps(sdoc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")
        gz_bytes = gzip.compress(sbytes, compresslevel=6, mtime=0)
        _atomic_write_bytes(sdir / fname, gz_bytes)
        shards.append({
            "id": sid,
            "file": f"{sdir.name}/{fname}",
            "bounds": bounds,
            "count": len(lf),
            "bytes": len(gz_bytes),
        })
        tot_gz += len(gz_bytes)
        if len(gz_bytes) > max_gz:
            max_gz = len(gz_bytes)
    for stale in sdir.glob("*.geojson.gz"):
        if stale.name not in keep_names:
            stale.unlink()
    shards.sort(key=lambda s: s["id"])
    doc = {**common, "cities": cities, "count": len(features), "shards": shards, "features": []}
    _atomic_write_bytes(out_path, (json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8"))
    print(f"    mapillary_signs: {len(features):,} signs across {len(cities)} areas in {len(shards)} shards "
          f"({tot_gz / (1 << 20):.2f} MiB gz total, max {max_gz / 1024:.0f} KiB) → {out_path}", flush=True)
    return doc


FACING = MLY.parent / "mapillary_facing"
FACING_BOX = 0.02  # degrees
FULL = 1500  # a page asked for 2000 comes with 1700 to 1900 of them and says nothing of the rest
SAME_M = 3.0  # a sign of the layer and the API's own row of it


def _shard_files():
    return sorted(SHARDS_DIR.glob("*.geojson.gz"))


def fetch_facing(only=None, workers: int = 10, rps: float = 4.0) -> None:
    """`aligned_direction` of every sign of the layer that has a code, by box, fullest first (a rerun resumes)."""
    import collections
    import urllib.error
    import urllib.parse
    import urllib.request
    from concurrent.futures import ThreadPoolExecutor

    from .osm_full import MLY_API, _RateLimiter, mly_token
    token, limiter = mly_token(), _RateLimiter(rps)
    if not token:
        raise SystemExit("Mapillary: no token")
    boxes, classes = collections.Counter(), collections.Counter()
    for f in _shard_files():
        for x in json.loads(gzip.decompress(f.read_bytes()))["features"]:
            lon, lat = x["geometry"]["coordinates"]
            if x["properties"].get("qcvn") and (not only or (only[0] <= lon <= only[2] and only[1] <= lat <= only[3])):
                boxes[int(lon / FACING_BOX), int(lat / FACING_BOX)] += 1
                classes[x["properties"]["v"]] += 1
    values = ",".join(sorted(classes))
    FACING.mkdir(parents=True, exist_ok=True)

    def ask(b):
        q = urllib.parse.urlencode(dict(fields="object_value,geometry,aligned_direction", limit=2000, object_values=values,
                                        bbox=",".join(f"{v:.6f}" for v in b)), safe=",")
        req = urllib.request.Request(f"{MLY_API}?{q}", headers={"Authorization": f"OAuth {token}"})
        for k in range(5):
            limiter.wait()
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    return json.loads(r.read()).get("data", [])
            except urllib.error.HTTPError as e:
                if e.code in (401, 403):
                    raise RuntimeError(f"Mapillary: HTTP {e.code}") from None
                if e.code == 429:
                    limiter.backoff(60.0 * (k + 1))
                elif k >= 1:
                    return None  # (too much asked for: split)
            except OSError:
                limiter.backoff(5.0 * (k + 1))
        return None

    def one(ij):
        out = FACING / f"{ij[0]}_{ij[1]}.json"
        if out.exists():
            return -1
        todo, rows = [tuple(round(v * FACING_BOX, 6) for v in (ij[0], ij[1], ij[0] + 1, ij[1] + 1))], []
        while todo:
            b = todo.pop()
            d = ask(b)
            if d is None or len(d) >= FULL:
                if b[2] - b[0] < 1e-3:
                    raise RuntimeError(f"Mapillary box {ij}: no answer")
                mx, my = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
                todo += [(b[0], b[1], mx, my), (mx, b[1], b[2], my), (b[0], my, mx, b[3]), (mx, my, b[2], b[3])]
                continue
            rows += [[f["object_value"], *(round(c, 7) for c in f["geometry"]["coordinates"]), round(f["aligned_direction"])]
                     for f in d if f.get("aligned_direction") is not None and f.get("geometry")]
        _atomic_write_bytes(out, json.dumps(rows).encode())
        return len(rows)

    def safe(ij):
        try:
            return one(ij)
        except RuntimeError as e:
            print(f"    {e}", flush=True)
            if "HTTP 40" in str(e):
                raise
            return -2

    with ThreadPoolExecutor(workers) as pool:
        for n, _ in enumerate(pool.map(safe, [ij for ij, _ in boxes.most_common()]), 1):
            if n % 50 == 0 or n == len(boxes):
                print(f"    facing: {n}/{len(boxes)} boxes", flush=True)


def with_facing(features, facing) -> int:
    """Puts `h` on each feature whose class stands in `facing` ([value, lon, lat, degrees]) within SAME_M; -> how many."""
    grid: dict = {}
    for r in facing:
        grid.setdefault(_cell(r[1], r[2]), []).append(r)
    n = 0
    for x in features:
        lon, lat = x["geometry"]["coordinates"]
        i, j = _cell(lon, lat)
        best = min(((_dist_m(lon, lat, r[1], r[2]), r[3]) for a in (-1, 0, 1) for b in (-1, 0, 1)
                    for r in grid.get((i + a, j + b), ()) if r[0] == x["properties"]["v"]), default=None)
        if best and best[0] <= SAME_M:
            x["properties"]["h"] = best[1] % 360
            n += 1
    return n


def with_codes(features) -> int:
    """Gives each feature without a code the one its class has now (mapillary_classes.json) -> how many got one."""
    n = 0
    for x in features:
        p = x["properties"]
        code, arch = mapillary_to_qcvn(p["v"]) or (None, None)
        if "qcvn" not in p and code:
            x["properties"] = {"qcvn": code, **p, "arch": arch}
            n += 1
    return n


def apply_facing() -> None:
    rows = [r for f in FACING.glob("*_*.json") for r in json.loads(f.read_text())]
    index, n, tot, coded = json.loads(OUT.read_text(encoding="utf-8")), 0, 0, 0
    size = {s["id"]: s for s in index["shards"]}
    for f in _shard_files():
        doc = json.loads(gzip.decompress(f.read_bytes()))
        coded += with_codes(doc["features"])
        n += with_facing(doc["features"], rows)
        tot += len(doc["features"])
        gz = gzip.compress((json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8"),
                           compresslevel=6, mtime=0)
        _atomic_write_bytes(f, gz)
        size[doc["shard"]]["bytes"] = len(gz)
    _atomic_write_bytes(OUT, (json.dumps(index, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8"))
    print(f"    facing: {n:,} of {tot:,} signs; {coded:,} got a code", flush=True)


if __name__ == "__main__":
    import sys
    if sys.argv[1:2] == ["facing"]:
        fetch_facing([float(v) for v in sys.argv[2].split(",")] if len(sys.argv) > 2 else None)
        apply_facing()
    elif sys.argv[1:2] == ["codes"]:
        apply_facing()
    else:
        build()
