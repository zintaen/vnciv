"""The artifact store: a private, content-addressed backup of the inputs git does not hold (data/raw, the useful part
of data/interim, the Blender sources). The manifest (data/MANIFEST.json, committed) says which file had which content;
the bytes live in the private R2 bucket vnciv-raw (never the public vnciv-tiles).

    uv run python tools/store.py scan                 # refresh data/MANIFEST.json (re-hashes only changed files)
    uv run python tools/store.py push                 # scan, then upload the objects the bucket lacks
    uv run python tools/store.py status               # changes since the manifest, bytes per source, bucket size
    uv run python tools/store.py verify [source|path] # re-hash local files against the manifest
    uv run python tools/store.py pull [source|path ...] [--to DIR]   # restore (default: in place)
    uv run python tools/store.py gc --keep N [--dry-run]             # drop objects of all but the newest 1+N vintages

Large lazy web binaries (the site's sprite sheets, ground textures, big kit packs: WEB_MIN and up, never fetched before a
first frame) go to the public tiles CDN under content-hash names, listed in data/web-assets.json (committed: path →
sha256, bytes, name). The site keeps its paths: `pull --web` puts each file in place from the CDN (CI and a fresh clone).
    uv run python tools/store.py web-scan              # refresh data/web-assets.json from the tracked files
    uv run python tools/store.py web-push --dry-run    # the exact uploads (incremental: skips existing CDN blobs)
    uv run python tools/store.py web-push [--force]    # owner: upload missing/changed blobs (S3 when configured, else wrangler)
    uv run python tools/store.py web-verify            # every CDN copy answers with the manifest's hash
    uv run python tools/store.py pull --web            # fetch missing or changed ones (a match is left alone)
    uv run python tools/store.py cdn-status            # audit vnciv-tiles bucket: live vs kept vs unused blobs
    uv run python tools/store.py cdn-gc [--apply] [--scope all|assets|pmtiles|osm] [--min-age-days N]
    uv run python tools/store.py cdn-delete <key ...> [--apply] [--force]  # delete explicit vnciv-tiles keys

The tile archives the site reads from web/dev/ on localhost (h3, game scenes, country, streets; the regress suite, the
memory gate and validate_world read them) are named in web/data/h3.json and web/data/game/*.json (file, url, dev_url,
sha256). `pull --dev` downloads the ones missing or changed from the tiles CDN, verified by hash (~700 MB); `dev-key`
prints one hash of their sha256s (CI's cache key).
    uv run python tools/store.py pull --dev

Bucket layout: objects/<sha[:2]>/<sha> (".pK" suffixes when split into 256 MiB parts, wrangler's limit is 300 MiB),
index.json ({sha: [bytes, stored bytes, encoding, parts]} plus the list of snapshots), snapshots/<UTC time>.json
(the manifest at each push: the vintages gc chooses from). Identical files are stored once; renames cost nothing.
Text-like files are gzipped when that saves 10 %; already-compressed formats are stored as they are.

Transport: the S3 API when R2 keys are set (env R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, or the same
lines in ~/.config/vnciv/r2.env), otherwise wrangler (`npx wrangler@4.169.0 login` once). See docs/DATA_REFRESH.md.
"""
from __future__ import annotations

import concurrent.futures as cf
import datetime as dt
import fnmatch
import gzip
import hashlib
import http.client
import hmac
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline.slices import slices  # noqa: E402  (standard library only: `pull` runs on a bare python3)
MANIFEST = "data/MANIFEST.json"
BUCKET = "vnciv-raw"
WRANGLER = ["npx", "--yes", "wrangler@4.169.0"]  # same pin as tools/tiles_upload.py
TREES = ["data/raw", "data/interim", "tools/blender"]
# derived caches the builders rebuild from data/raw in minutes (7.1 GB): not worth the bucket space
SKIP = ("data/interim/country/", "data/interim/h3/", "data/interim/osmfull/")  # (osmfull: the full-tag store, ~7 min, and the street caches, ~5 min: 5.8 GB)
KEEP = ("data/interim/osmfull/accuracy.sqlite",)  # (but the accuracy gate's extract of it: CI has no full-tag store)
PART = 256 << 20
NET_WORKERS = 16
SUBPROC_WORKERS = 12
PACKED = {".gz", ".zip", ".png", ".jpg", ".jpeg", ".webp", ".pbf", ".xlsx", ".docx", ".pdf", ".npz", ".blend", ".7z",
          ".bz2", ".xz", ".zst", ".mp3", ".opus", ".m4a", ".ktx2", ".jp2", ".pmtiles", ".parquet"}
FREE_TIER = 10e9
LICENCE = {"blender": "MIT (the project's own models, like the repository)",
           "interim": "derived from the data/raw sources it was built from"}


def wanted(rel: str) -> bool:
    name = rel.rsplit("/", 1)[-1]
    if name.startswith(".") or name.endswith((".part", ".tmp", ".blend1")) or (rel.startswith(SKIP) and rel not in KEEP):
        return False
    return not rel.startswith("tools/blender/") or rel.endswith(".blend")


def source_of(rel: str) -> str:
    p = rel.split("/")
    if p[:2] == ["data", "raw"]:
        if len(p) == 3:
            return "raw"  # loose files directly in data/raw
        return p[3] if p[2] == "big" and len(p) > 4 else p[2]
    return "interim" if p[:2] == ["data", "interim"] else "blender"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def registry() -> dict:
    try:
        sys.path.insert(0, str(ROOT))
        from pipeline.sources import BY_ID
        return BY_ID
    except Exception as e:  # licences are a nicety; the backup must not depend on every builder importing
        print(f"  (no licences: pipeline.sources did not import: {e})")
        return {}


def load_manifest(root: Path = ROOT) -> dict:
    p = root / MANIFEST
    return json.loads(p.read_text()) if p.exists() else {"sources": {}}


def entries(man: dict) -> dict:
    """path → [sha, bytes, mtime, retrieved] across all sources."""
    return {p: e for s in man["sources"].values() for p, e in s["files"].items()}


def walk(root: Path):
    """(repo-relative path, path, stat) of every file the store keeps, sorted."""
    for tree in TREES:
        for dirpath, dirs, files in os.walk(root / tree, followlinks=True):
            dirs.sort()
            for name in sorted(files):
                path = Path(dirpath) / name
                rel = path.relative_to(root).as_posix()
                if wanted(rel):
                    yield rel, path, path.stat()


def scan(root: Path = ROOT, reg: dict | None = None, quiet=False) -> dict:
    old = entries(load_manifest(root))
    reg = registry() if reg is None else reg
    provenance = {}  # data/raw/<src>/manifest.json, written by pipeline/fetch.py: the retrieval dates
    sources: dict = {}
    hashed = 0
    for rel, path, st in walk(root):
        prev = old.get(rel)
        if prev and prev[1] == st.st_size and prev[2] == int(st.st_mtime):
            sha = prev[0]
        else:
            sha = sha256_file(path)
            hashed += 1
        man_path = path.parent / "manifest.json"
        if man_path not in provenance:
            try:
                provenance[man_path] = dict(json.loads(man_path.read_text()))
            except (OSError, ValueError, TypeError):
                provenance[man_path] = {}
        m = provenance[man_path].get(path.name)
        sid = source_of(rel)
        src = sources.setdefault(sid, {"licence": (reg.get(sid) or {}).get("license") or LICENCE.get(sid),
                                       "files": {}})
        src["files"][rel] = [sha, st.st_size, int(st.st_mtime), m.get("retrieved") if isinstance(m, dict) else None]
    man = {"version": 1, "sources": dict(sorted(sources.items()))}
    out = root / MANIFEST
    out.write_text(dump(man))
    if not quiet:
        n = sum(len(s["files"]) for s in sources.values())
        print(f"{MANIFEST}: {n} files in {len(sources)} sources, {hashed} hashed, {out.stat().st_size / 1e3:.0f} kB")
    return man


def dump(man: dict) -> str:
    """One file per line, so git diffs show exactly which inputs changed."""
    out = ['{"version": 1, "sources": {']
    for i, (sid, s) in enumerate(man["sources"].items()):
        files = ",\n".join(f"  {json.dumps(p, ensure_ascii=False)}: {json.dumps(e)}" for p, e in s["files"].items())
        tail = "," if i < len(man["sources"]) - 1 else ""
        out.append(f' {json.dumps(sid)}: {{"licence": {json.dumps(s["licence"], ensure_ascii=False)}, "files": {{\n'
                   f'{files}}}}}{tail}')
    out.append("}}")
    return "\n".join(out) + "\n"


def encode(path: Path, data: bytes) -> tuple[bytes, str]:
    """gzip text-like files when it saves at least 10 %; leave compressed formats alone."""
    if path.suffix.lower() in PACKED:
        return data, ""
    z = gzip.compress(data, compresslevel=6, mtime=0)
    return (z, "gz") if len(z) <= 0.9 * len(data) else (data, "")


def decode(data: bytes, enc: str) -> bytes:
    return gzip.decompress(data) if enc == "gz" else data


def obj_key(sha: str) -> str:
    return f"objects/{sha[:2]}/{sha}"


def part_keys(sha: str, parts: int) -> list[str]:
    return [obj_key(sha)] if parts == 1 else [f"{obj_key(sha)}.p{k}" for k in range(parts)]


# ---------------------------------------------------------------------------------------------------- transports

def sigv4(method, host, path, payload_hash, key_id, secret, region, when, headers=None, query="") -> dict:
    """AWS Signature V4 headers, as R2's S3 API wants them."""
    amz = when.strftime("%Y%m%dT%H%M%SZ")
    h = {k.lower(): v for k, v in (headers or {}).items()}
    h |= {"host": host, "x-amz-date": amz, "x-amz-content-sha256": payload_hash}
    names = ";".join(sorted(h))
    canon = "\n".join([method, path, query, *(f"{k}:{h[k].strip()}" for k in sorted(h)), "", names, payload_hash])
    scope = f"{amz[:8]}/{region}/s3/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", amz, scope, hashlib.sha256(canon.encode()).hexdigest()])
    k = ("AWS4" + secret).encode()
    for m in (amz[:8], region, "s3", "aws4_request"):
        k = hmac.new(k, m.encode(), hashlib.sha256).digest()
    sig = hmac.new(k, to_sign.encode(), hashlib.sha256).hexdigest()
    h["authorization"] = f"AWS4-HMAC-SHA256 Credential={key_id}/{scope},SignedHeaders={names},Signature={sig}"
    return h


class S3:
    def __init__(self, account, key_id, secret, bucket=BUCKET):
        self.host, self.key_id, self.secret, self.bucket = f"{account}.r2.cloudflarestorage.com", key_id, secret, bucket

    def _req(self, method, key, body=b"", headers=None, query=""):
        path = f"/{self.bucket}" if not key else f"/{self.bucket}/{key}"
        h = sigv4(method, self.host, path, hashlib.sha256(body).hexdigest(), self.key_id, self.secret, "auto",
                  dt.datetime.now(dt.timezone.utc), headers=headers, query=query)
        url = f"https://{self.host}{path}" + (f"?{query}" if query else "")
        req = urllib.request.Request(url, data=body if method == "PUT" else None, method=method, headers=h)
        with urllib.request.urlopen(req, timeout=600) as r:
            return r.read()

    def put_object(self, key: str, body: bytes, content_type: str | None = None, cache_control: str | None = None):
        headers = {}
        if content_type:
            headers["content-type"] = content_type
        if cache_control:
            headers["cache-control"] = cache_control
        return retried(lambda: self._req("PUT", key, body, headers=headers or None))

    def put_many(self, pairs):
        with cf.ThreadPoolExecutor(NET_WORKERS) as ex:
            list(ex.map(lambda kv: self._req("PUT", kv[0], Path(kv[1]).read_bytes()), pairs))

    def get(self, key) -> bytes | None:
        try:
            return self._req("GET", key)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            raise

    def list_objects(self, prefix: str = "") -> list[dict]:
        out, token = [], None
        ns = {"s": "http://s3.amazonaws.com/doc/2006-03-01/"}
        while True:
            params = [("list-type", "2")]
            if prefix:
                params.append(("prefix", prefix))
            if token:
                params.append(("continuation-token", token))
            params.sort()
            qs = "&".join(f"{urllib.parse.quote(a, safe='-_.~')}={urllib.parse.quote(b, safe='-_.~')}" for a, b in params)
            xml = ET.fromstring(retried(lambda: self._req("GET", "", query=qs)))
            for c in xml.findall("s:Contents", ns):
                out.append({
                    "key": c.findtext("s:Key", default="", namespaces=ns),
                    "size": int(c.findtext("s:Size", default="0", namespaces=ns)),
                    "last_modified": c.findtext("s:LastModified", default="", namespaces=ns),
                })
            if xml.findtext("s:IsTruncated", namespaces=ns) == "true":
                token = xml.findtext("s:NextContinuationToken", namespaces=ns)
            else:
                break
        return out

    def delete(self, keys):
        with cf.ThreadPoolExecutor(NET_WORKERS) as ex:
            list(ex.map(lambda k: retried(lambda: self._req("DELETE", k)), keys))


class Wrangler:
    def __init__(self, bucket=BUCKET):
        self.bucket = bucket

    def _run(self, args, ok_missing=False):
        r = subprocess.run(WRANGLER + args, capture_output=True, text=True)
        if r.returncode and not (ok_missing and "does not exist" in r.stdout + r.stderr):
            raise RuntimeError(f"wrangler {' '.join(args[:3])} failed:\n{r.stdout[-2000:]}{r.stderr[-2000:]}")
        return r.returncode == 0

    def put_many(self, pairs):
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump([{"key": k, "file": str(p)} for k, p in pairs], f)
        try:  # `r2 bulk put` (hidden, experimental in 4.169) uploads a list in one process, 20 at a time
            self._run(["r2", "bulk", "put", self.bucket, "--filename", f.name, "--remote", "--force"])
        finally:
            os.unlink(f.name)

    def get(self, key) -> bytes | None:
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "o"
            if not self._run(["r2", "object", "get", f"{self.bucket}/{key}", "--file", str(out), "--remote"],
                             ok_missing=True):
                return None
            return out.read_bytes()

    def delete(self, keys):
        with cf.ThreadPoolExecutor(SUBPROC_WORKERS) as ex:
            list(ex.map(lambda k: self._run(["r2", "object", "delete", f"{self.bucket}/{k}", "--remote"]), keys))


def r2_keys() -> dict:
    env = {k: os.environ[k] for k in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY") if k in os.environ}
    f = Path.home() / ".config/vnciv/r2.env"
    if len(env) < 3 and f.exists():
        for line in f.read_text().splitlines():
            k, _, v = line.strip().removeprefix("export ").partition("=")
            if k.startswith("R2_") and v:
                env.setdefault(k, v.strip().strip('"\''))
    return env


def backend():
    k = r2_keys()
    if len(k) == 3:
        return S3(k["R2_ACCOUNT_ID"], k["R2_ACCESS_KEY_ID"], k["R2_SECRET_ACCESS_KEY"])
    return Wrangler()


def tiles_keys() -> dict:
    """S3 credentials for vnciv-tiles (env or ~/.config/vnciv/r2.env; accepts CLOUDFLARE_ACCOUNT_ID or R2_ACCOUNT_ID)."""
    names = ("R2_ACCOUNT_ID", "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")
    env = {k: os.environ[k] for k in names if k in os.environ}
    f = Path.home() / ".config/vnciv/r2.env"
    if f.exists():
        for line in f.read_text().splitlines():
            k, _, v = line.strip().removeprefix("export ").partition("=")
            if k in names and v:
                env.setdefault(k, v.strip().strip("\"'"))
    acc = env.get("R2_ACCOUNT_ID") or env.get("CLOUDFLARE_ACCOUNT_ID")
    kid, sec = env.get("R2_ACCESS_KEY_ID"), env.get("R2_SECRET_ACCESS_KEY")
    if acc and kid and sec:
        return {"R2_ACCOUNT_ID": acc, "R2_ACCESS_KEY_ID": kid, "R2_SECRET_ACCESS_KEY": sec}
    return {}


def tiles_backend() -> S3 | None:
    k = tiles_keys()
    if len(k) == 3:
        return S3(k["R2_ACCOUNT_ID"], k["R2_ACCESS_KEY_ID"], k["R2_SECRET_ACCESS_KEY"], WEB_BUCKET)
    return None


# ---------------------------------------------------------------------------------------------------- commands

def load_index(be) -> dict:
    raw = be.get("index.json")
    return json.loads(raw) if raw else {"objects": {}, "snapshots": []}


def put_json(be, key, obj):
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "o.json"
        p.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False))
        be.put_many([(key, p)])


def push(be, root: Path = ROOT, man: dict | None = None, batch_bytes=1 << 30, batch_n=300):
    man = man or scan(root)
    idx = load_index(be)
    todo = {}  # sha → first path with it (dedupe: one object per content)
    for p, e in entries(man).items():
        if e[0] not in idx["objects"]:
            todo.setdefault(e[0], p)
    print(f"{len(todo)} objects to upload ({sum(entries(man)[p][1] for p in todo.values()) / 1e9:.2f} GB before "
          f"compression); {len(idx['objects'])} already in the bucket")
    sent = stored_total = 0
    items = list(todo.items())
    while items:
        with tempfile.TemporaryDirectory() as tmp:
            pairs, meta, size = [], {}, 0
            while items and len(meta) < batch_n and size < batch_bytes:
                sha, rel = items.pop(0)
                path = root / rel
                data = path.read_bytes()
                if hashlib.sha256(data).hexdigest() != sha:
                    print(f"  ! {rel} changed since the scan: skipped (run push again)")
                    continue
                body, enc = encode(path, data)
                chunks = [body[i:i + PART] for i in range(0, len(body), PART)] or [b""]
                for key, chunk in zip(part_keys(sha, len(chunks)), chunks):
                    if enc or len(chunks) > 1:
                        f = Path(tmp) / key.replace("/", "_")
                        f.write_bytes(chunk)
                        pairs.append((key, f))
                    else:
                        pairs.append((key, path))
                meta[sha] = [len(data), len(body), enc, len(chunks)]
                size += len(body)
            if pairs:
                be.put_many(pairs)
            idx["objects"].update(meta)
            put_json(be, "index.json", idx)  # after every batch, so an interrupted push resumes where it stopped
            sent += len(meta)
            stored_total += size
            print(f"  {sent}/{len(todo)} objects, {stored_total / 1e9:.2f} GB sent")
    snap = f"snapshots/{dt.datetime.now(dt.timezone.utc):%Y%m%dT%H%M%S}Z-{len(idx['snapshots'])}.json"
    put_json(be, snap, man)
    idx["snapshots"].append(snap)
    put_json(be, "index.json", idx)
    print(f"pushed {sent} objects, {stored_total / 1e9:.3f} GB; snapshot {snap}; bucket holds "
          f"{sum(o[1] for o in idx['objects'].values()) / 1e9:.2f} GB of the {FREE_TIER / 1e9:.0f} GB free tier")
    return sent, stored_total


def select(man: dict, args: list[str]) -> dict:
    if not args:
        return entries(man)
    out = {}
    for sid, s in man["sources"].items():
        for p, e in s["files"].items():
            if any(a == sid or p == a or p.startswith(a.rstrip("/") + "/") for a in args):
                out[p] = e
    return out


def verify(root: Path = ROOT, args=()) -> list[str]:
    bad = []
    for p, e in select(load_manifest(root), list(args)).items():
        f = root / p
        if not f.exists():
            bad.append(f"missing  {p}")
        elif sha256_file(f) != e[0]:
            bad.append(f"changed  {p}")
    return bad


def pull(be, root: Path = ROOT, args=(), dest: Path | None = None) -> int:
    dest = dest or root
    sel = select(load_manifest(root), list(args))
    if args and not sel:
        raise SystemExit(f"nothing in {MANIFEST} matches {' '.join(args)} (a source id, a path or a folder/)")
    idx = load_index(be)
    todo = {p: e for p, e in sel.items() if not ((dest / p).exists() and sha256_file(dest / p) == e[0])}
    missing = [p for p, e in todo.items() if e[0] not in idx["objects"]]
    for p in missing:
        print(f"  ! not in the bucket: {p}")

    def one(item):
        p, e = item
        size, _, enc, parts = idx["objects"][e[0]]
        chunks = [be.get(k) for k in part_keys(e[0], parts)]
        if any(c is None for c in chunks):
            raise RuntimeError(f"{p}: object {e[0]} is missing parts")
        data = decode(b"".join(chunks), enc)
        if hashlib.sha256(data).hexdigest() != e[0]:
            raise RuntimeError(f"{p}: hash mismatch after download")
        out = dest / p
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_name(out.name + ".part")
        tmp.write_bytes(data)
        tmp.replace(out)
        os.utime(out, (e[2], e[2]))
        return len(data)

    with cf.ThreadPoolExecutor(NET_WORKERS) as ex:
        n = sum(ex.map(one, [(p, e) for p, e in todo.items() if p not in missing]))
    print(f"restored {len(todo) - len(missing)} files ({n / 1e6:.1f} MB) to {dest}; "
          f"{len(sel) - len(todo)} already matched")
    return len(todo) - len(missing)


def keep_set(snapshots: list[dict], keep: int) -> set[str]:
    """Objects the newest 1+keep vintages of each source need. A vintage is a distinct set of (path, sha) of one
    source across the snapshots (oldest first); renames and unchanged pushes do not make new vintages."""
    vintages: dict[str, list] = {}
    for man in snapshots:
        for sid, s in man["sources"].items():
            v = frozenset((p, e[0]) for p, e in s["files"].items())
            seen = vintages.setdefault(sid, [])
            if v in seen:
                seen.remove(v)
            seen.append(v)
    return {sha for vs in vintages.values() for v in vs[-(keep + 1):] for _, sha in v}


def gc(be, keep: int, dry=False, root: Path = ROOT):
    idx = load_index(be)
    snaps = [json.loads(be.get(k)) for k in idx["snapshots"]] + [load_manifest(root)]
    live = keep_set(snaps, keep)
    dead = [sha for sha in idx["objects"] if sha not in live]
    freed = sum(idx["objects"][s][1] for s in dead)
    print(f"gc --keep {keep}: {len(dead)} of {len(idx['objects'])} objects unused ({freed / 1e6:.1f} MB)")
    if dry or not dead:
        return dead
    be.delete([k for s in dead for k in part_keys(s, idx["objects"][s][3])])
    for s in dead:
        del idx["objects"][s]
    put_json(be, "index.json", idx)
    return dead


def status(be, root: Path = ROOT):
    man = load_manifest(root)
    old = entries(man)
    now = {rel: [st.st_size, int(st.st_mtime)] for rel, _, st in walk(root)}  # no re-hashing: size and mtime
    changed = [p for p in now if p in old and now[p] != old[p][1:3]]
    new = [p for p in now if p not in old]
    gone = [p for p in old if p not in now]
    print(f"since {MANIFEST}: {len(new)} new, {len(changed)} changed, {len(gone)} missing locally")
    for p in (new + changed + gone)[:20]:
        print("  ", p)
    idx = load_index(be)
    print(f"{'source':34} {'files':>6} {'MB':>9} {'not in bucket':>14}")
    for sid, s in sorted(man["sources"].items(), key=lambda kv: -sum(e[1] for e in kv[1]["files"].values())):
        size = sum(e[1] for e in s["files"].values())
        miss = sum(1 for e in s["files"].values() if e[0] not in idx["objects"])
        print(f"{sid:34} {len(s['files']):>6} {size / 1e6:>9.1f} {miss:>14}")
    stored = sum(o[1] for o in idx["objects"].values())
    print(f"bucket {BUCKET}: {len(idx['objects'])} objects, {stored / 1e9:.2f} GB stored "
          f"({stored / FREE_TIER:.0%} of the 10 GB free tier), {len(idx['snapshots'])} snapshots")


# ---------------------------------------------------------------------------------------------------- web binaries

WEB_MANIFEST = "data/web-assets.json"
ACCURACY_MANIFEST = "data/accuracy-extract.json"
TILES_ORIGIN = "https://tiles.atlasvn.online/"
WEB_BUCKET, WEB_PREFIX, WEB_CDN = "vnciv-tiles", "assets/", "https://tiles.atlasvn.online/assets/"
WEB_MIN = 200 << 10  # bytes: smaller files stay in git
WEB_KINDS = (".webp", ".png", ".jpg", ".ktx2", ".glb.gz", ".wasm", ".json.gz", ".bin.gz", ".gz")  # (the first that fits)
WEB_TYPES = {".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".ktx2": "image/ktx2",
             ".glb.gz": "application/gzip", ".json.gz": "application/gzip", ".bin.gz": "application/gzip", ".gz": "application/gzip", ".wasm": "application/wasm"}
IMMUTABLE = "public, max-age=31536000, immutable"


def web_kind(rel: str) -> str | None:
    return next((k for k in WEB_KINDS if rel.endswith(k)), None)


def ignored_web_assets(root: Path = ROOT) -> set[str]:
    """Exact web/assets/* paths or glob patterns listed in .gitignore (live R2-hosted CDN binaries stripped from git)."""
    gi = root / ".gitignore"
    if not gi.is_file():
        return set()
    out = set()
    for line in gi.read_text().splitlines():
        s = line.strip()
        if not s or s.startswith("#") or s.startswith("!"):
            continue
        rel = s.lstrip("/")
        if rel.startswith("web/assets/"):
            out.add(rel)
    return out


def _matches_ignored_web(rel: str, exact: set[str], globs: tuple[str, ...]) -> bool:
    return rel in exact or any(fnmatch.fnmatchcase(rel, pat) for pat in globs)


def web_scan(root: Path = ROOT, files=None) -> dict:
    """data/web-assets.json from tracked and .gitignore-ignored web/assets binaries of WEB_MIN and more (all lazy:
    tests/test_payload_budget.py caps any file fetched before a first frame at 200 kB)."""
    old = load_web(root).get("files", {})
    auto = files is None
    if auto:  # tracked binaries + on-disk binaries (including .gitignore'd CDN assets) + previously listed entries
        found = set(old)
        if (root / ".git").exists():
            out = subprocess.run(["git", "ls-files", "-z", "web/assets"], cwd=root, capture_output=True, check=True).stdout
            found |= {f for f in out.decode().split("\0") if f}
        assets_dir = root / "web/assets"
        if assets_dir.is_dir():
            for p in assets_dir.rglob("*"):
                if p.is_file() and not p.is_symlink():
                    found.add(p.relative_to(root).as_posix())
        files = found
    cdn_ignored = ignored_web_assets(root) if auto else set()
    exact_ignored = {p for p in cdn_ignored if not any(c in p for c in "*?[")}
    glob_ignored = tuple(sorted(p for p in cdn_ignored if any(c in p for c in "*?[")))
    man = {}
    for rel in sorted(files):
        p = root / rel
        if web_kind(rel) and p.is_file() and not p.is_symlink() and (p.stat().st_size >= WEB_MIN or rel in old or _matches_ignored_web(rel, exact_ignored, glob_ignored)):  # (a listed or CDN-ignored file stays listed under WEB_MIN)
            sha = sha256_file(p)
            man[rel] = {"sha256": sha, "bytes": p.stat().st_size, "name": sha[:20] + web_kind(rel)}
    has_gi = (root / ".gitignore").is_file()
    for rel, e in old.items():  # (a file that left git for the CDN stays listed: pull --web brings it back; obsolete deleted entries not in .gitignore are pruned)
        p = root / rel
        if rel not in man and not p.exists() and not p.is_symlink():
            if not auto or not has_gi or _matches_ignored_web(rel, exact_ignored, glob_ignored):
                man[rel] = e
    doc = {"rule": f"web binaries of {WEB_MIN >> 10} kB and more, lazy only; served from {WEB_CDN}<name> "
                   "(bucket " + WEB_BUCKET + ", immutable); tools/store.py pull --web puts them at their paths",
           "cdn": WEB_CDN, "files": man}
    (root / WEB_MANIFEST).write_text(json.dumps(doc, indent=1) + "\n")
    return doc


def load_web(root: Path = ROOT) -> dict:
    p = root / WEB_MANIFEST
    return json.loads(p.read_text()) if p.exists() else {}


def web_push_cmds(root: Path = ROOT) -> list[tuple[str, dict, list[str]]]:
    return [(rel, e, WRANGLER + ["r2", "object", "put", f"{WEB_BUCKET}/{WEB_PREFIX}{e['name']}", "--file", rel,
                                 "--content-type", WEB_TYPES[web_kind(rel)], "--cache-control", IMMUTABLE, "--remote"])
            for rel, e in load_web(root).get("files", {}).items()]


def _pmtiles_files_from_doc(doc) -> set[str]:
    out = set()

    def walk_o(o):
        if isinstance(o, dict):
            if ({"url", "dev_url", "sha256"} <= o.keys() or ("sha256" in o and str(o.get("file", "")).endswith(".pmtiles"))) and o.get("file"):
                out.update(f for f, _, _ in slices(o)) if o.get("slice") else out.add(str(o["file"]))
            elif "url" in o and "sha256" in o and str(o["url"]).startswith(TILES_ORIGIN) and str(o["url"]).endswith(".pmtiles"):
                out.add(str(o["url"]).removeprefix(TILES_ORIGIN))
            for v in o.values():
                walk_o(v)
        elif isinstance(o, list):
            for v in o:
                walk_o(v)
    if doc:
        walk_o(doc)
    return out


def _manifest_tiles_keys(web_doc: dict | None, tile_docs: list[dict], acc_doc: dict | None) -> dict[str, set[str]]:
    assets = {WEB_PREFIX + e["name"] for e in (web_doc or {}).get("files", {}).values() if e.get("name")}
    pmtiles = set()
    for d in tile_docs:
        pmtiles |= _pmtiles_files_from_doc(d)
    osm = set()
    url = str((acc_doc or {}).get("url") or "")
    if url.startswith(TILES_ORIGIN):
        osm.add(url.removeprefix(TILES_ORIGIN))
    return {"assets": assets, "pmtiles": pmtiles, "osm": osm}


def cdn_live_keys(root: Path = ROOT) -> dict[str, set[str]]:
    web_doc = load_web(root)
    tile_paths = [root / "web/data/h3.json", *sorted((root / "web/data/game").glob("*.json"))]
    tile_docs = [json.loads(p.read_text()) for p in tile_paths if p.exists()]
    acc_p = root / ACCURACY_MANIFEST
    acc_doc = json.loads(acc_p.read_text()) if acc_p.exists() else None
    return _manifest_tiles_keys(web_doc, tile_docs, acc_doc)


def cdn_ref_keys(ref: str, root: Path = ROOT) -> set[str]:
    if not (root / ".git").exists():
        return set()
    ls = subprocess.run(
        ["git", "ls-tree", "-r", "--name-only", ref, "--", WEB_MANIFEST, ACCURACY_MANIFEST, "web/data/h3.json", "web/data/game"],
        cwd=root, capture_output=True, text=True,
    )
    if ls.returncode != 0:
        return set()
    paths = [p for p in ls.stdout.splitlines() if p.endswith(".json")]
    if not paths:
        return set()

    def git_json(rel):
        r = subprocess.run(["git", "show", f"{ref}:{rel}"], cwd=root, capture_output=True, text=True)
        return json.loads(r.stdout) if r.returncode == 0 else None

    web_doc = git_json(WEB_MANIFEST) if WEB_MANIFEST in paths else None
    acc_doc = git_json(ACCURACY_MANIFEST) if ACCURACY_MANIFEST in paths else None
    tile_docs = [d for p in paths if p == "web/data/h3.json" or p.startswith("web/data/game/") if (d := git_json(p)) is not None]
    by_scope = _manifest_tiles_keys(web_doc, tile_docs, acc_doc)
    return {k for ks in by_scope.values() for k in ks}


def default_keep_refs(root: Path = ROOT) -> list[str]:
    if not (root / ".git").exists():
        return []
    r = subprocess.run(["git", "rev-parse", "--verify", "--quiet", "origin/main"],
                       cwd=root, capture_output=True, text=True)
    tags = subprocess.run(["git", "tag", "-l", "v*", "--sort=-v:refname"], cwd=root, capture_output=True, text=True).stdout.split()[:2]  # (the way back to an older model: pipeline/model_switch.py)
    return [*(["origin/main"] if r.returncode == 0 else []), *tags]


def _cdn_head_size(url: str) -> int | None:
    def head():
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "vnciv-store"})
        with urllib.request.urlopen(req, timeout=30) as r:
            cl = r.headers.get("Content-Length")
            return int(cl) if cl is not None else None
    try:
        return retried(head)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def web_push(root: Path = ROOT, dry=True, force=False, s3=None, head_fn=None):
    cmds = web_push_cmds(root)
    if s3 is None and head_fn is None:
        s3 = tiles_backend()
    if force:
        todo, skipped = cmds, 0
    elif s3 is not None:
        remote = {o["key"]: o["size"] for o in s3.list_objects(WEB_PREFIX)}
        todo = [(rel, e, cmd) for rel, e, cmd in cmds if remote.get(WEB_PREFIX + e["name"]) != e["bytes"]]
        skipped = len(cmds) - len(todo)
    else:
        fn = head_fn or _cdn_head_size
        if head_fn is None and len(cmds) > 1:
            with cf.ThreadPoolExecutor(NET_WORKERS) as ex:
                sizes = list(ex.map(lambda item: fn(WEB_CDN + item[1]["name"]), cmds))
        else:
            sizes = [fn(WEB_CDN + e["name"]) for _, e, _ in cmds]
        todo = [item for item, sz in zip(cmds, sizes) if sz != item[1]["bytes"]]
        skipped = len(cmds) - len(todo)
    todo_bytes = sum(e["bytes"] for _, e, _ in todo)
    print(f"{len(todo)} to upload ({todo_bytes / (1 << 20):.1f} MB), {skipped} already on CDN → {WEB_CDN}")
    for rel, e, _ in todo:
        print(f"{rel}\t{e['bytes']}\t{e['name']}\t{WEB_CDN}{e['name']}")
    if not dry and todo:
        for rel, e, _ in todo:
            if sha256_file(root / rel) != e["sha256"]:
                sys.exit(f"{rel} changed since web-scan; run web-scan first")
        if s3 is not None:
            def upload_one(item):
                rel, e, _ = item
                s3.put_object(WEB_PREFIX + e["name"], (root / rel).read_bytes(),
                              content_type=WEB_TYPES[web_kind(rel)], cache_control=IMMUTABLE)
            with cf.ThreadPoolExecutor(min(NET_WORKERS, len(todo))) as ex:
                list(ex.map(upload_one, todo))
        else:
            for _, _, cmd in todo:
                subprocess.run(cmd, cwd=root, check=True)
    elif dry and s3 is None and todo:
        print("\n# the commands (run from the repository root):")
        print("\n".join(" ".join(f"'{a}'" if " " in a else a for a in cmd) for _, _, cmd in todo))
    return len(todo), skipped


def _key_scope(key: str) -> str | None:
    if key.startswith(WEB_PREFIX):
        return "assets"
    if key.endswith(".pmtiles") and "/" not in key:
        return "pmtiles"
    if key.startswith("osm/accuracy-"):
        return "osm"
    return None


def _parse_iso(ts: str) -> dt.datetime | None:
    if not ts:
        return None
    try:
        return dt.datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None


def cdn_audit(objects: list[dict], live_by_scope: dict[str, set[str]], kept_keys=(), scope: str = "all",
              min_age_days: float = 0.0, now: dt.datetime | None = None) -> dict:
    if scope not in ("all", "assets", "pmtiles", "osm"):
        raise ValueError(f"unknown cdn scope {scope!r}")
    now = now or dt.datetime.now(dt.timezone.utc)
    live_all = {k for ks in live_by_scope.values() for k in ks}
    kept_set = set(kept_keys) - live_all
    cats = {name: [] for name in ("live", "kept", "recent", "unused", "other_scope", "unknown")}
    for obj in sorted(objects, key=lambda o: o["key"]):
        key = obj["key"]
        ks = _key_scope(key)
        if key in live_all:
            cats["live"].append(obj)
        elif key in kept_set:
            cats["kept"].append(obj)
        elif ks is None:
            cats["unknown"].append(obj)
        elif scope != "all" and ks != scope:
            cats["other_scope"].append(obj)
        else:
            lm = _parse_iso(obj.get("last_modified", ""))
            age_days = (now - lm).total_seconds() / 86400 if lm else 0.0
            if min_age_days > 0 and age_days < min_age_days:
                cats["recent"].append(obj)
            else:
                cats["unused"].append(obj)
    return {"live_by_scope": live_by_scope, "kept_set": kept_set, **cats}


def _resolve_cdn_state(s3, root: Path = ROOT, keep_refs=None, scope: str = "all", min_age_days: float = 0.0):
    refs = default_keep_refs(root) if keep_refs is None else list(keep_refs)
    kept_keys = set().union(*(cdn_ref_keys(r, root) for r in refs)) if refs else set()
    live_by_scope = cdn_live_keys(root)
    objects = s3.list_objects()
    audit = cdn_audit(objects, live_by_scope, kept_keys, scope=scope, min_age_days=min_age_days)
    return audit, refs, objects


def cdn_status(s3, root: Path = ROOT, keep_refs=None) -> dict:
    audit, refs, objects = _resolve_cdn_state(s3, root=root, keep_refs=keep_refs)
    total_b = sum(o["size"] for o in objects)
    print(f"bucket {WEB_BUCKET}: {len(objects)} objects, {total_b / 1e9:.2f} GB ({total_b / FREE_TIER:.0%} of 10 GB free tier)")
    for label, items in (("live", audit["live"]), ("kept (" + (",".join(refs) or "none") + ")", audit["kept"]),
                         ("unused", audit["unused"]), ("unknown", audit["unknown"])):
        b = sum(o["size"] for o in items)
        print(f"  {label:28s}: {len(items):4d} objs, {b / 1e6:8.2f} MB")
    for sc in ("assets", "pmtiles", "osm"):
        sub = [o for o in audit["unused"] if _key_scope(o["key"]) == sc]
        if sub:
            print(f"    unused {sc:19s}: {len(sub):4d} objs, {sum(o['size'] for o in sub) / 1e6:8.2f} MB")
    if audit["unused"]:
        print("  top unused:")
        for o in sorted(audit["unused"], key=lambda x: (-x["size"], x["key"]))[:12]:
            print(f"    {o['size'] / 1e6:7.2f} MB  {(o.get('last_modified') or '')[:10]}  {o['key']}")
    return audit


def cdn_gc(s3, root: Path = ROOT, apply=False, scope: str = "all", min_age_days: float = 0.0, keep_refs=None) -> list[str]:
    audit, refs, _ = _resolve_cdn_state(s3, root=root, keep_refs=keep_refs, scope=scope, min_age_days=min_age_days)
    unused = audit["unused"]
    freed = sum(o["size"] for o in unused)
    print(f"cdn-gc (scope={scope}, min_age={min_age_days:g}d, keep_refs={refs or 'none'}): "
          f"{len(unused)} unused objects ({freed / 1e6:.2f} MB)")
    for o in sorted(unused, key=lambda x: (-x["size"], x["key"]))[:25]:
        print(f"  {o['size'] / 1e6:7.2f} MB  {(o.get('last_modified') or '')[:10]}  {o['key']}")
    if len(unused) > 25:
        print(f"  ... and {len(unused) - 25} more")
    keys = [o["key"] for o in unused]
    if not apply:
        if keys:
            print("dry-run: pass --apply to delete unused objects")
        return keys
    if keys:
        s3.delete(keys)
        print(f"deleted {len(keys)} objects ({freed / 1e6:.2f} MB)")
    return keys


def cdn_delete(s3, keys: list[str], root: Path = ROOT, apply=False, force=False, keep_refs=None) -> list[str]:
    norm = list(dict.fromkeys(k.lstrip("/") for k in keys if k))
    if not norm:
        sys.exit("cdn-delete: specify at least one object key")
    refs = default_keep_refs(root) if keep_refs is None else list(keep_refs)
    live_all = {k for ks in cdn_live_keys(root).values() for k in ks}
    kept = (set().union(*(cdn_ref_keys(r, root) for r in refs)) if refs else set()) - live_all
    if not force:
        protected = [k for k in norm if k in live_all or k in kept]
        if protected:
            sys.exit(f"refusing to delete live/kept CDN keys without --force: {', '.join(protected)}")
    present = {o["key"]: o["size"] for o in s3.list_objects()}
    targets = [k for k in norm if k in present]
    for k in norm:
        if k not in present:
            print(f"  ! not in {WEB_BUCKET}: {k}")
    total_b = sum(present[k] for k in targets)
    print(f"cdn-delete: {len(targets)} target objects ({total_b / 1e6:.2f} MB)")
    if not apply:
        if targets:
            print("dry-run: pass --apply to delete target objects")
        return targets
    if targets:
        s3.delete(targets)
        print(f"deleted {len(targets)} objects ({total_b / 1e6:.2f} MB)")
    return targets


def retried(do, tries: int = 4):
    """Run do() again after a network error (timeout, reset, TLS handshake), waiting 5, 15, 45 s; HTTP errors are final."""
    for i in range(tries):
        try:
            return do()
        except urllib.error.HTTPError:
            raise
        except (OSError, http.client.HTTPException) as e:  # OSError covers URLError, timeouts, resets; HTTPException a body cut short
            if i == tries - 1:
                raise
            print(f"store: network error ({e}); retry {i + 1}/{tries - 1}", file=sys.stderr, flush=True)
            time.sleep(5 * 3 ** i)


def fetch(url: str, tries: int = 4) -> bytes | None:
    def get():
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "vnciv-store"}), timeout=60) as r:
            return r.read()
    try:
        return retried(get, tries)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def web_verify(root: Path = ROOT) -> list[str]:
    man = load_web(root)
    items = list(man.get("files", {}).items())
    if not items:
        return []
    cdn = man["cdn"]

    def _check(item: tuple[str, dict]) -> str | None:
        rel, e = item
        url = cdn + e["name"]
        b = fetch(url)
        if b is None or hashlib.sha256(b).hexdigest() != e["sha256"]:
            return f"{rel}: {'missing on' if b is None else 'wrong bytes at'} {url}"
        return None

    bad = []
    with cf.ThreadPoolExecutor(NET_WORKERS) as ex:
        for err in ex.map(_check, items):
            if err is not None:
                bad.append(err)
    return bad


def _cache_dir() -> Path | None:
    d = os.environ.get("VNCIV_STORE_CACHE", "").strip()
    return Path(d) if d else None


def _cache_get(sha: str, dest: Path, expected_bytes: int | None = None) -> bool:
    c = _cache_dir()
    if not c:
        return False
    src = c / sha[:2] / sha
    try:
        st = src.stat()
    except OSError:
        return False
    if not src.is_file() or (expected_bytes is not None and st.st_size != expected_bytes):
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f"{dest.name}.part.{os.getpid()}.{threading.get_ident()}")
    try:
        try:
            os.link(src, tmp)
        except OSError:
            shutil.copy2(src, tmp)
        tmp.replace(dest)
        return True
    finally:
        tmp.unlink(missing_ok=True)


def _cache_put(sha: str, src: Path) -> None:
    c = _cache_dir()
    if not c:
        return
    dst = c / sha[:2] / sha
    if dst.exists():
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(f".{sha}.tmp.{os.getpid()}.{threading.get_ident()}")
    try:
        try:
            os.link(src, tmp)
        except OSError:
            shutil.copy2(src, tmp)
        tmp.replace(dst)
    except OSError:
        pass
    finally:
        tmp.unlink(missing_ok=True)


def web_key(root: Path = ROOT) -> str:
    man = load_web(root).get("files", {})
    raw = "\n".join(f"{rel}:{man[rel]['sha256']}" for rel in sorted(man))
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


def web_one(rel: str, root: Path = ROOT, get=fetch) -> bool:
    """One listed web binary that is not here yet: from the CDN to its place (HQ shows a model the moment it is asked for)."""
    man = load_web(root)
    e = man.get("files", {}).get(rel)
    if not e or (root / rel).exists():
        return False
    b = get(man["cdn"] + e["name"], 1)
    if b is None or hashlib.sha256(b).hexdigest() != e["sha256"]:
        return False
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(f"{p.name}.part.{os.getpid()}.{threading.get_ident()}")
    tmp.write_bytes(b)
    tmp.replace(p)
    return True


def web_pull(root: Path = ROOT, get=fetch) -> int:
    """Put every listed web binary in place; a local file (or VNCIV_STORE_CACHE entry) with the right hash is left alone."""
    man = load_web(root)
    files = man.get("files", {})
    todo = []
    cached = 0
    for rel, e in files.items():
        p = root / rel
        if p.is_file() and p.stat().st_size == e["bytes"] and sha256_file(p) == e["sha256"]:
            _cache_put(e["sha256"], p)
            continue
        if _cache_get(e["sha256"], p, e["bytes"]):
            cached += 1
            continue
        todo.append((rel, e, p))
    if todo:
        print(f"pull --web: {len(todo)} files, {sum(e['bytes'] for _, e, _ in todo) / 1e6:.0f} MB to download (Ctrl-C stops; what has arrived is kept)", flush=True)

    def pull_one(item):
        rel, e, p = item
        b = get(man["cdn"] + e["name"])
        if b is None or hashlib.sha256(b).hexdigest() != e["sha256"]:
            raise SystemExit(f"pull --web: {rel}: the CDN copy {man['cdn']}{e['name']} is {'missing' if b is None else 'different'}")
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b)
        _cache_put(e["sha256"], p)

    if todo:
        if get is fetch and len(todo) > 1:
            with cf.ThreadPoolExecutor(NET_WORKERS) as ex:
                list(ex.map(pull_one, todo))
        else:
            for item in todo:
                pull_one(item)
    n = len(todo)
    print(f"pull --web: {n} fetched, {cached} cached, {len(files) - n - cached} already in place")
    return n + cached


def dev_archives(root: Path = ROOT) -> list[dict]:
    """Every {file, url, dev_url, sha256, bytes} the site's tile manifests name (h3.json, game/*.json), by dev_url."""
    out = {}

    def walk(o):
        if isinstance(o, dict):
            if {"url", "dev_url", "sha256"} <= o.keys():
                out[o["dev_url"]] = o
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    for p in [root / "web/data/h3.json", *sorted((root / "web/data/game").glob("*.json"))]:
        if p.exists():
            walk(json.loads(p.read_text()))
    return [out[k] for k in sorted(out)]


def dev_pull(root: Path = ROOT) -> int:
    """Put every tile archive at web/<dev_url> from the CDN (or VNCIV_STORE_CACHE); a matching file is left alone."""
    n = 0
    cached = 0
    lack = sum(a.get("bytes", 0) for a in dev_archives(root) if not (root / "web" / a["dev_url"]).is_file())
    if lack:
        print(f"pull --dev: {lack / 1e6:.0f} MB to download or take from the cache (optional: without them the game reads the same maps over the net)", flush=True)
    for a in dev_archives(root):
        p = root / "web" / a["dev_url"]
        if p.is_file() and p.stat().st_size == a.get("bytes", p.stat().st_size) and sha256_file(p) == a["sha256"]:
            _cache_put(a["sha256"], p)
            continue
        if _cache_get(a["sha256"], p, a.get("bytes")):
            cached += 1
            print(f"pull --dev: {a['dev_url']} (cached, {p.stat().st_size >> 20} MB)", flush=True)
            continue
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(".part")
        urls = [a["url"].replace(a["file"], f) for f, _, _ in slices(a)] if a.get("slice") else [a["url"]]

        def get():
            h = hashlib.sha256()
            with open(tmp, "wb") as f:
                for u in urls:
                    with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "vnciv-store"}), timeout=60) as r:
                        while chunk := r.read(1 << 20):
                            h.update(chunk)
                            f.write(chunk)
            return h
        h = retried(get)
        if h.hexdigest() != a["sha256"]:
            tmp.unlink()
            sys.exit(f"pull --dev: {a['url']} does not match its sha256 in the manifest")
        tmp.replace(p)
        _cache_put(a["sha256"], p)
        n += 1
        print(f"pull --dev: {a['dev_url']} ({p.stat().st_size >> 20} MB)", flush=True)
    print(f"pull --dev: {n} fetched, {cached} cached, {len(dev_archives(root)) - n - cached} already in place")
    return n + cached


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        sys.exit(__doc__)
    cmd, args = argv[0], argv[1:]
    if cmd == "scan":
        scan()
    elif cmd == "verify":
        bad = verify(ROOT, args)
        print("\n".join(bad) or "all files match the manifest")
        sys.exit(1 if bad else 0)
    elif cmd == "push":
        push(backend())
    elif cmd == "web-scan":
        print(f"{len(web_scan()['files'])} files in {WEB_MANIFEST}")
    elif cmd == "web-push":
        web_push(dry="--dry-run" in args, force="--force" in args)
    elif cmd == "web-verify":
        bad = web_verify()
        print("\n".join(bad) or "every CDN copy matches")
        sys.exit(1 if bad else 0)
    elif cmd in ("cdn-status", "cdn-gc", "cdn-delete"):
        s3 = tiles_backend()
        if s3 is None:
            sys.exit("vnciv-tiles S3 keys missing: set CLOUDFLARE_ACCOUNT_ID (or R2_ACCOUNT_ID), "
                     "R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY in env or ~/.config/vnciv/r2.env")
        keep_refs, scope, min_age, pos = None, "all", 0.0, []
        i = 0
        while i < len(args):
            a = args[i]
            if a == "--no-keep-ref":
                keep_refs = []
            elif a == "--keep-ref" and i + 1 < len(args):
                keep_refs = [*(keep_refs or []), args[i + 1]]
                i += 1
            elif a == "--scope" and i + 1 < len(args):
                scope = args[i + 1]
                i += 1
            elif a == "--min-age-days" and i + 1 < len(args):
                min_age = float(args[i + 1])
                i += 1
            elif a in ("--apply", "--dry-run", "--force"):
                pass
            else:
                pos.append(a)
            i += 1
        if cmd == "cdn-status":
            cdn_status(s3, keep_refs=keep_refs)
        elif cmd == "cdn-gc":
            cdn_gc(s3, apply="--apply" in args and "--dry-run" not in args,
                   scope=scope, min_age_days=min_age, keep_refs=keep_refs)
        else:
            cdn_delete(s3, pos, apply="--apply" in args and "--dry-run" not in args,
                       force="--force" in args, keep_refs=keep_refs)
    elif cmd == "pull" and "--web" in args:
        web_pull()
    elif cmd == "web-key":
        print(web_key())
    elif cmd == "pull" and "--dev" in args:
        dev_pull()
    elif cmd == "dev-key":
        print(hashlib.sha256(" ".join(a["sha256"] for a in dev_archives()).encode()).hexdigest()[:16])
    elif cmd == "pull":
        dest = None
        if "--to" in args:
            i = args.index("--to")
            dest = Path(args[i + 1]).resolve()
            args = args[:i] + args[i + 2:]
        pull(backend(), ROOT, args, dest)
    elif cmd == "status":
        status(backend())
    elif cmd == "gc":
        keep = int(args[args.index("--keep") + 1]) if "--keep" in args else 2
        gc(backend(), keep, dry="--dry-run" in args)
    else:
        sys.exit(f"unknown command {cmd}\n{__doc__}")


if __name__ == "__main__":
    main(sys.argv[1:])
