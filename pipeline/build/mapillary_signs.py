"""Mapillary traffic-sign detections → separate publicly downloadable ODbL 1.0 GeoJSON layer.

    uv run --group h3 python -m pipeline.build.mapillary_signs
        → web/data/game/mapillary-signs.json

Reads the cached Map Features API tile files in data/raw/big/mapillary_points/*.json (populated by
`pipeline.build.osm_full fetch_mapillary --cities hn,dn,hcm`), keeps traffic signs only, drops detections within 10 m
of an OpenStreetMap-mapped sign (OpenStreetMap wins) or in occupied Hoàng Sa (game_city.OCCUPIED), self-dedupes
same-kind detections within 4 m keeping the newest sighting, and writes a standalone ODbL 1.0 RFC 7946 FeatureCollection
for display alongside OpenStreetMap data.
"""
from __future__ import annotations

import datetime as dt
import json
import math
import re
import sqlite3
import unicodedata
from pathlib import Path

from ..fetch import ROOT
from .game_city import OCCUPIED
from .osm_full import MLY, STORE

OUT = ROOT / "web" / "data" / "game" / "mapillary-signs.json"
MANIFEST = ROOT / "web" / "data" / "game" / "manifest.json"
M_PER_DEG_LAT = 111_320.0
CELL_DEG = 0.0002  # ~22 m spatial hash bucket
WARN_BYTES = 20 * 1024 * 1024  # warn before approaching Cloudflare Workers' 25 MiB cap
_SPEED_RE = re.compile(r"^regulatory--maximum-speed-limit-(\d+)\b")
_PRIMARY_CITIES = ("hn", "dn", "hcm")


def _nfc(s: str) -> str:
    return unicodedata.normalize("NFC", s)


def mapillary_to_qcvn(value: str) -> tuple[str, str] | None:
    """Map a Mapillary map_features object_value to (QCVN 41 code, catalog archetype) for traffic signs only."""
    if not isinstance(value, str):
        return None
    v = value.strip().lower()
    if not v:
        return None
    if v.startswith("regulatory--no-entry"):
        return ("P.102", "prop.sign.noentry")
    if v.startswith("regulatory--stop"):
        return ("R.122", "prop.sign.prohibit")
    if v.startswith("regulatory--yield") or v.startswith("warning--yield"):
        return ("W.208", "prop.sign.warn")
    m = _SPEED_RE.match(v)
    if m:
        return (f"P.127:{m.group(1)}", "prop.sign.prohibit")
    if v.startswith("regulatory--no-left-turn"):
        return ("P.123a", "prop.sign.prohibit")
    if v.startswith("regulatory--no-right-turn"):
        return ("P.123b", "prop.sign.prohibit")
    if v.startswith("regulatory--no-u-turn"):
        return ("P.124a", "prop.sign.prohibit")
    if v.startswith("regulatory--no-parking") or v.startswith("regulatory--no-stopping"):
        return ("P.130", "prop.sign.prohibit")
    if v.startswith("regulatory--roundabout"):
        return ("R.303", "prop.sign.mandatory")
    if v.startswith(("regulatory--keep", "regulatory--turn", "regulatory--go-straight")):
        return ("R.301", "prop.sign.mandatory")
    if v.startswith("regulatory--"):
        return ("P.101", "prop.sign.prohibit")
    if v.startswith("warning--"):
        return ("W.201", "prop.sign.warn")
    if v.startswith("information--"):
        return ("I.401", "prop.sign.indicate")
    if v.startswith("complementary--"):
        return ("S.501", "prop.sign.post_plate")
    return None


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
        if any(ka == arch and kq == qcvn and _dist_m(lon, lat, klon, klat) <= dedupe_self_m
               for dx in (-1, 0, 1) for dy in (-1, 0, 1)
               for klon, klat, ka, kq in kept_grid.get((cx + dx, cy + dy), ())):
            continue
        kept_grid.setdefault((cx, cy), []).append((lon, lat, arch, qcvn))
        city = _city_for(lon, lat, cities_meta)
        props = {
            "qcvn": _nfc(qcvn),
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
        f["properties"]["qcvn"],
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


def build(raw_dir: Path = MLY, out_path: Path = OUT, store_path: Path = STORE,
          manifest_path: Path = MANIFEST) -> dict:
    """Build web/data/game/mapillary-signs.json from cached Mapillary tile files."""
    raw_dir, out_path = Path(raw_dir), Path(out_path)
    cities_meta = []
    if Path(manifest_path).exists():
        cities_meta = json.loads(Path(manifest_path).read_text(encoding="utf-8")).get("cities", [])
    raw_rows = _load_raw_rows(raw_dir)
    osm_signs = load_osm_signs(store_path) if raw_rows else ()
    features = build_features(raw_rows, osm_signs=osm_signs, cities_meta=cities_meta)
    cities = sorted({f["properties"]["city"] for f in features})
    doc = {
        "type": "FeatureCollection",
        "version": 1,
        "built": dt.date.today().isoformat(),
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
        "cities": cities,
        "count": len(features),
        "features": features,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
    tmp = out_path.with_suffix(".part")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(out_path)
    size = out_path.stat().st_size
    if size > WARN_BYTES:
        print(f"    WARNING: {out_path} is {size / (1 << 20):.1f} MiB (approaching 25 MiB Cloudflare limit)", flush=True)
    print(f"    mapillary_signs: {len(features):,} signs across {cities or ['none']} → {out_path}", flush=True)
    return doc


if __name__ == "__main__":
    build()
