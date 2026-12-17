"""Download Wikimedia Commons multi-angle CC0 / Public-domain / CC-BY reference photos.

Writes image files to:
    data/interim/photoreal_3d/wikimedia_refs/<domain>/<id>.<ext>
    data/interim/photoreal_3d/wikimedia_refs/<domain>/<id>__<idx>.<ext>  (extra angles)
and license/attribution metadata to:
    data/interim/photoreal_3d/wikimedia_refs/manifest.json

Every kept photo passes strict Wikimedia Commons free-license verification
matching `tests/test_licence.py` and `tests/test_photos.py` (no NC, ND, fair use,
missing author, or HTML-corrupted artist strings).
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import html
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_OUT_DIR = ROOT / "data" / "interim" / "photoreal_3d" / "wikimedia_refs"
UA = {"User-Agent": "vnciv-photoreal-refs/1.0 (https://zintaen.github.io/vnciv/; Commons licence verification)"}

CANONICAL_DOMAINS = (
    "vehicle", "person", "animal", "flora", "building",
    "structure", "prop", "vessel", "rail", "fx",
)
DOMAIN_ALIASES = {
    "vehicles": "vehicle",
    "people": "person",
    "persons": "person",
    "animals": "animal",
    "plants": "flora",
    "buildings": "building",
    "structures": "structure",
    "props": "prop",
    "vessels": "vessel",
    "boats": "vessel",
    "ships": "vessel",
    "trains": "rail",
}

STRICT_FREE_RE = re.compile(r"^(CC0|Public domain|PD.*|CC BY(-SA)? \d\.\d( \w+)?)$")
INPUT_FREE_RE = re.compile(
    r"^(CC0(\b.*)?|CC[- ]BY([- ]SA)?[- ]\d\.\d(\b[- ]\w+)?|Public domain.*|PD\b.*|Copyrighted free use)$",
    re.I,
)
BAD_RE = re.compile(
    r"\b(NC|ND)\b|non-?commercial|no[- ]deriv|fair use|non-?free|all rights reserved|unknown",
    re.I,
)
IMG_EXTS = (".jpg", ".jpeg", ".png", ".webp")
MIN_WIDTH = 600

DEFAULT_HERO_TARGETS = [
    {
        "domain": "vehicle",
        "id": "car_mazda_3",
        "queries": ["Mazda3", "Mazda 3 sedan", "Mazda3 2019", "Mazda 3"],
    },
    {
        "domain": "vehicle",
        "id": "car_vinfast_vf3",
        "queries": ["VinFast VF 3", "VinFast VF3", "VF 3 VinFast"],
    },
    {
        "domain": "vehicle",
        "id": "yamaha_exciter",
        "queries": ["Yamaha Jupiter MX 150", "Yamaha Y15ZR", "Yamaha Exciter 150", "Yamaha Exciter", "Yamaha 135LC"],
    },
]


def _normalize_domain(raw: str) -> str:
    d = raw.strip().lower()
    d = DOMAIN_ALIASES.get(d, d)
    if d not in CANONICAL_DOMAINS:
        raise ValueError(f"Unknown ref domain {raw!r}; expected one of {CANONICAL_DOMAINS}")
    return d


def _plain(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip(" ,;")


def _normalize_licence_name(short: str) -> str | None:
    s = re.sub(r"\s+", " ", short.replace("-", " ")).strip()
    if re.match(r"^CC0\b", s, re.I):
        return "CC0"
    if re.match(r"^Public domain\b", s, re.I):
        return "Public domain"
    if re.match(r"^PD\b", s, re.I):
        return s[:64]
    m = re.match(r"^CC BY(?:\s+(SA))?\s+(\d\.\d)(?:\s+(\w+))?", s, re.I)
    if m:
        sa = "-SA" if m.group(1) else ""
        ver = m.group(2)
        port = f" {m.group(3)}" if m.group(3) else ""
        norm = f"CC BY{sa} {ver}{port}"
        if STRICT_FREE_RE.match(norm):
            return norm
    return None


def _parse_licence(meta: dict) -> tuple[str, str] | None:
    g = lambda k: (meta.get(k) or {}).get("value", "")
    short_raw = _plain(str(g("LicenseShortName")))
    terms_raw = _plain(str(g("UsageTerms")))
    if not short_raw or BAD_RE.search(short_raw) or BAD_RE.search(terms_raw):
        return None
    if g("NonFree") in ("true", True) or _plain(str(g("Restrictions"))):
        return None
    if g("Copyrighted") == "False" and not re.match(r"(PD|Public)", short_raw, re.I):
        return None
    if short_raw.lower().startswith("copyrighted") or not INPUT_FREE_RE.match(short_raw):
        return None
    norm = _normalize_licence_name(short_raw)
    if not norm or not STRICT_FREE_RE.match(norm) or BAD_RE.search(norm):
        return None
    lic_url = str(g("LicenseUrl")).strip().replace("http://", "https://", 1)
    if not lic_url.startswith("https://"):
        if norm == "CC0":
            lic_url = "https://creativecommons.org/publicdomain/zero/1.0/"
        elif norm.startswith("Public domain") or norm.startswith("PD"):
            lic_url = "https://commons.wikimedia.org/wiki/Commons:Public_domain"
        else:
            return None
    return norm, lic_url


_RATE_LOCK = threading.Lock()
_NEXT_REQ_AT = 0.0


def _pace_request(min_interval: float = 0.35) -> None:
    """Global cross-thread request pacing to respect Wikimedia Commons rate limits."""
    global _NEXT_REQ_AT
    with _RATE_LOCK:
        now = time.monotonic()
        wait = _NEXT_REQ_AT - now
        if wait > 0:
            time.sleep(wait)
        _NEXT_REQ_AT = time.monotonic() + min_interval


def _http_get_bytes(url: str, tries: int = 6) -> bytes:
    last_err: Exception | None = None
    for k in range(tries):
        _pace_request(0.35)
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as resp:
                return resp.read()
        except urllib.error.HTTPError as e:
            last_err = e
            wait = min(30.0, 2.0 * (k + 1))
            if e.code == 429:
                ra = e.headers.get("Retry-After") if e.headers else None
                if ra and ra.isdigit():
                    wait = min(45.0, max(wait, float(ra) + 0.5))
                else:
                    wait = min(45.0, 4.0 * (k + 1))
                with _RATE_LOCK:
                    global _NEXT_REQ_AT
                    _NEXT_REQ_AT = max(_NEXT_REQ_AT, time.monotonic() + wait * 0.5)
            time.sleep(wait)
        except (urllib.error.URLError, TimeoutError) as e:
            last_err = e
            time.sleep(min(20.0, 2.0 * (k + 1)))
    raise RuntimeError(f"Failed GET {url}: {last_err}")


def _commons_api(**params) -> dict:
    q = urllib.parse.urlencode({**params, "format": "json", "formatversion": 2})
    url = f"https://commons.wikimedia.org/w/api.php?{q}"
    last_err: str | None = None
    for k in range(5):
        raw = _http_get_bytes(url)
        data = json.loads(raw.decode("utf-8"))
        if "error" not in data and "query" in data:
            time.sleep(0.15)
            return data
        last_err = str(data.get("error") or "missing query payload")
        time.sleep(min(10.0, 1.0 * (k + 1)))
    raise RuntimeError(f"Commons API failed ({url}): {last_err}")


def _search_files(query: str, limit: int = 12) -> list[str]:
    j = _commons_api(
        action="query",
        list="search",
        srnamespace=6,
        srsearch=f"{query} filetype:bitmap",
        srlimit=limit,
    )
    hits = j.get("query", {}).get("search", [])
    return [h["title"] for h in hits if h.get("title", "").startswith("File:")]


def _inspect_files(titles: list[str], min_width: int = MIN_WIDTH) -> list[dict]:
    if not titles:
        return []
    rank = {t: i for i, t in enumerate(titles)}
    pages: list[dict] = []
    for start in range(0, len(titles), 25):
        j = _commons_api(
            action="query",
            prop="imageinfo",
            iiprop="url|size|mime|extmetadata",
            iiextmetadatafilter="LicenseShortName|LicenseUrl|UsageTerms|Artist|Credit|NonFree|Restrictions|Copyrighted",
            titles="|".join(titles[start:start + 25]),
            redirects=1,
        )
        pages.extend(j.get("query", {}).get("pages", []))
    out = []
    for p in pages:
        ii = (p.get("imageinfo") or [None])[0]
        if not ii or p.get("missing"):
            continue
        url = str(ii.get("url", "")).split("?")[0]
        ext = Path(urllib.parse.urlparse(url).path).suffix.lower()
        if ext not in IMG_EXTS or int(ii.get("width", 0)) < min_width:
            continue
        meta = ii.get("extmetadata", {})
        lic = _parse_licence(meta)
        if not lic:
            continue
        author = _plain(str((meta.get("Artist") or {}).get("value", "")))
        if not author or re.fullmatch(r"unknown( author)?|anonymous|\?", author, re.I):
            author = _plain(str((meta.get("Credit") or {}).get("value", "")))
            if re.fullmatch(r"(own work|self[- ]made|unknown|\?)", author, re.I):
                author = ""
        if not author or len(author) > 160 or "<" in author:
            continue
        page = str(ii.get("descriptionurl", ""))
        if not page.startswith("https://commons.wikimedia.org/wiki/File:"):
            continue
        out.append({
            "title": p["title"],
            "url": url,
            "ext": ext,
            "w": int(ii["width"]),
            "h": int(ii.get("height", 0)),
            "author": author,
            "lic": lic[0],
            "lic_url": lic[1],
            "page": page,
        })
    out.sort(key=lambda x: rank.get(x["title"], 10**6))
    return out


def _download_resized_or_orig(url: str, width: int, target_width: int = 1280) -> bytes:
    """Fetch a clean Wikimedia thumbnail at <= target_width when wider, else original."""
    if width > target_width:
        m = re.match(r"^(https://upload\.wikimedia\.org/wikipedia/commons)/(\w/\w\w/)(.+)$", url)
        if m:
            thumb_url = f"{m.group(1)}/thumb/{m.group(2)}{m.group(3)}/{target_width}px-{m.group(3)}"
            try:
                return _http_get_bytes(thumb_url)
            except Exception:
                pass
    return _http_get_bytes(url)


def fetch_target(
    out_dir: Path,
    domain: str,
    item_id: str,
    queries: list[str],
    explicit_files: list[str] | None = None,
    max_angles: int = 4,
    overwrite: bool = False,
) -> dict | None:
    dom = _normalize_domain(domain)
    dom_dir = out_dir / dom
    dom_dir.mkdir(parents=True, exist_ok=True)
    today = dt.date.today().isoformat()

    candidates: list[str] = []
    for f in explicit_files or []:
        title = f if f.startswith("File:") else f"File:{f}"
        if title not in candidates:
            candidates.append(title)
    for q in queries:
        for title in _search_files(q, limit=10):
            if title not in candidates:
                candidates.append(title)

    verified = _inspect_files(candidates)
    if not verified:
        print(f"[fetch_refs] WARNING: no CC0/PD/CC-BY verified photo found for {dom}/{item_id}", flush=True)
        return None

    selected = verified[:max_angles]
    saved_angles: list[dict] = []
    primary_rel: str | None = None
    for idx, info in enumerate(selected):
        suffix = "" if idx == 0 else f"__{idx}"
        fname = f"{item_id}{suffix}{info['ext']}"
        dst = dom_dir / fname
        rel = f"{dom}/{fname}"
        if idx == 0:
            primary_rel = rel
        if overwrite or not dst.exists() or dst.stat().st_size < 1024:
            blob = _download_resized_or_orig(info["url"], info["w"])
            dst.write_bytes(blob)
            time.sleep(0.25)
        saved_angles.append({
            "file": rel,
            "title": info["title"],
            "page": info["page"],
            "url": info["url"],
            "author": info["author"],
            "lic": info["lic"],
            "lic_url": info["lic_url"],
            "width": info["w"],
            "height": info["h"],
            "got": today,
        })

    primary = saved_angles[0]
    print(
        f"[fetch_refs] {dom}/{item_id}: saved {len(saved_angles)} angle(s) -> {primary_rel} "
        f"[{primary['lic']} by {primary['author']}]",
        flush=True,
    )
    return {
        "domain": dom,
        "id": item_id,
        "file": primary_rel,
        "page": primary["page"],
        "lic": primary["lic"],
        "lic_url": primary["lic_url"],
        "author": primary["author"],
        "got": today,
        "angles": saved_angles,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    ap.add_argument("--domain", default=None)
    ap.add_argument("--id", dest="item_id", default=None)
    ap.add_argument("--query", action="append", default=[], help="Search query (repeatable)")
    ap.add_argument("--file", action="append", default=[], help="Exact Commons File: title (repeatable)")
    ap.add_argument("--targets-json", type=Path, default=None, help="JSON list of {domain, id, queries, files?}")
    ap.add_argument("--heroes", action="store_true", help="Fetch the 3 hero vehicles (car_mazda_3, car_vinfast_vf3, yamaha_exciter)")
    ap.add_argument("--max-angles", type=int, default=4)
    ap.add_argument("--workers", type=int, default=12, help="Concurrent target workers (network I/O)")
    ap.add_argument("--overwrite", action="store_true")
    args = ap.parse_args()

    out_dir = args.out_dir.expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = out_dir / "manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    else:
        manifest = {"version": 1, "items": {}}

    targets: list[dict] = []
    if args.targets_json:
        targets.extend(json.loads(args.targets_json.read_text(encoding="utf-8")))
    elif args.domain and args.item_id:
        targets.append({
            "domain": args.domain,
            "id": args.item_id,
            "queries": args.query or [args.item_id.replace("_", " ")],
            "files": args.file,
        })
    elif args.heroes or not targets:
        targets.extend(DEFAULT_HERO_TARGETS)

    def _run_tgt(tgt: dict) -> dict | None:
        try:
            return fetch_target(
                out_dir,
                tgt["domain"],
                tgt["id"],
                tgt.get("queries", []),
                explicit_files=tgt.get("files"),
                max_angles=args.max_angles,
                overwrite=args.overwrite,
            )
        except Exception as exc:
            print(f"[fetch_refs] ERROR {tgt.get('domain')}/{tgt.get('id')}: {exc}", flush=True)
            return None

    n_w = max(1, min(int(args.workers), 4, len(targets))) if targets else 1
    if n_w > 1:
        with concurrent.futures.ThreadPoolExecutor(max_workers=n_w) as ex:
            for entry in ex.map(_run_tgt, targets):
                if entry:
                    manifest["items"][f"{entry['domain']}/{entry['id']}"] = entry
    else:
        for tgt in targets:
            entry = _run_tgt(tgt)
            if entry:
                manifest["items"][f"{entry['domain']}/{entry['id']}"] = entry

    manifest["updated"] = dt.date.today().isoformat()
    manifest["count"] = len(manifest["items"])
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[fetch_refs] wrote {manifest_path} ({manifest['count']} item(s))", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
