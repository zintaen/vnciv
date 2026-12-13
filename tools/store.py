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
    uv run python tools/store.py web-push --dry-run    # the exact uploads (file, size, hash name, destination)
    uv run python tools/store.py web-push              # owner: upload them (wrangler login or CLOUDFLARE_API_TOKEN)
    uv run python tools/store.py web-verify            # every CDN copy answers with the manifest's hash
    uv run python tools/store.py pull --web            # fetch missing or changed ones (a match is left alone)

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
import gzip
import hashlib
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
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = "data/MANIFEST.json"
BUCKET = "vnciv-raw"
WRANGLER = ["npx", "--yes", "wrangler@4.169.0"]  # same pin as tools/tiles_upload.py
TREES = ["data/raw", "data/interim", "tools/blender"]
# derived caches the builders rebuild from data/raw in minutes (7.1 GB): not worth the bucket space
SKIP = ("data/interim/country/", "data/interim/h3/", "data/interim/osmfull/")  # (osmfull: the full-tag store, ~7 min, and the street caches, ~5 min: 5.8 GB)
KEEP = ("data/interim/osmfull/accuracy.sqlite",)  # (but the accuracy gate's extract of it: CI has no full-tag store)
PART = 256 << 20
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

def sigv4(method, host, path, payload_hash, key_id, secret, region, when, headers=None) -> dict:
    """AWS Signature V4 headers (no query string), as R2's S3 API wants them."""
    amz = when.strftime("%Y%m%dT%H%M%SZ")
    h = {k.lower(): v for k, v in (headers or {}).items()}
    h |= {"host": host, "x-amz-date": amz, "x-amz-content-sha256": payload_hash}
    names = ";".join(sorted(h))
    canon = "\n".join([method, path, "", *(f"{k}:{h[k].strip()}" for k in sorted(h)), "", names, payload_hash])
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

    def _req(self, method, key, body=b""):
        path = f"/{self.bucket}/{key}"
        h = sigv4(method, self.host, path, hashlib.sha256(body).hexdigest(), self.key_id, self.secret, "auto",
                  dt.datetime.now(dt.timezone.utc))
        req = urllib.request.Request(f"https://{self.host}{path}", data=body if method == "PUT" else None,
                                     method=method, headers=h)
        with urllib.request.urlopen(req, timeout=600) as r:
            return r.read()

    def put_many(self, pairs):
        with cf.ThreadPoolExecutor(8) as ex:
            list(ex.map(lambda kv: self._req("PUT", kv[0], Path(kv[1]).read_bytes()), pairs))

    def get(self, key) -> bytes | None:
        try:
            return self._req("GET", key)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            raise

    def delete(self, keys):
        with cf.ThreadPoolExecutor(8) as ex:
            list(ex.map(lambda k: self._req("DELETE", k), keys))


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
        with cf.ThreadPoolExecutor(8) as ex:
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

    with cf.ThreadPoolExecutor(8) as ex:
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
WEB_BUCKET, WEB_PREFIX, WEB_CDN = "vnciv-tiles", "assets/", "https://tiles.atlasvn.online/assets/"
WEB_MIN = 200 << 10  # bytes: smaller files stay in git
WEB_KINDS = (".webp", ".png", ".jpg", ".ktx2", ".glb.gz", ".wasm", ".json.gz")
WEB_TYPES = {".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".ktx2": "image/ktx2",
             ".glb.gz": "application/gzip", ".json.gz": "application/gzip", ".wasm": "application/wasm"}
IMMUTABLE = "public, max-age=31536000, immutable"


def web_kind(rel: str) -> str | None:
    return next((k for k in WEB_KINDS if rel.endswith(k)), None)


def ignored_web_assets(root: Path = ROOT) -> set[str]:
    """Exact web/assets/* paths listed in .gitignore (the live R2-hosted CDN binaries stripped from git)."""
    gi = root / ".gitignore"
    if not gi.is_file():
        return set()
    out = set()
    for line in gi.read_text().splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        rel = s.lstrip("/")
        if rel.startswith("web/assets/"):
            out.add(rel)
    return out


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
    man = {}
    for rel in sorted(files):
        p = root / rel
        if web_kind(rel) and p.is_file() and not p.is_symlink() and (p.stat().st_size >= WEB_MIN or rel in old):  # (a listed file stays listed under WEB_MIN: the limit is when a file must leave git)
            sha = sha256_file(p)
            man[rel] = {"sha256": sha, "bytes": p.stat().st_size, "name": sha[:20] + web_kind(rel)}
    cdn_ignored = ignored_web_assets(root) if auto else set()
    has_gi = (root / ".gitignore").is_file()
    for rel, e in old.items():  # (a file that left git for the CDN stays listed: pull --web brings it back; obsolete deleted entries not in .gitignore are pruned)
        p = root / rel
        if rel not in man and not p.exists() and not p.is_symlink():
            if not auto or not has_gi or rel in cdn_ignored:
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


def web_push(root: Path = ROOT, dry=True):
    cmds = web_push_cmds(root)
    total = sum(e["bytes"] for _, e, _ in cmds)
    print(f"{len(cmds)} files, {total / (1 << 20):.1f} MB → {WEB_CDN}")
    for rel, e, cmd in cmds:
        print(f"{rel}\t{e['bytes']}\t{e['name']}\t{WEB_CDN}{e['name']}")
        if not dry:
            if sha256_file(root / rel) != e["sha256"]:
                sys.exit(f"{rel} changed since web-scan; run web-scan first")
            subprocess.run(cmd, cwd=root, check=True)
    if dry:
        print("\n# the commands (run from the repository root):")
        print("\n".join(" ".join(f"'{a}'" if " " in a else a for a in cmd) for _, _, cmd in cmds))


def retried(do, tries: int = 4):
    """Run do() again after a network error (timeout, reset, TLS handshake), waiting 5, 15, 45 s; HTTP errors are final."""
    for i in range(tries):
        try:
            return do()
        except urllib.error.HTTPError:
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            if i == tries - 1:
                raise
            print(f"store: network error ({e}); retry {i + 1}/{tries - 1}", file=sys.stderr, flush=True)
            time.sleep(5 * 3 ** i)


def fetch(url: str) -> bytes | None:
    def get():
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "vnciv-store"}), timeout=60) as r:
            return r.read()
    try:
        return retried(get)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def web_verify(root: Path = ROOT) -> list[str]:
    man = load_web(root)
    bad = []
    for rel, e in man.get("files", {}).items():
        b = fetch(man["cdn"] + e["name"])
        if b is None or hashlib.sha256(b).hexdigest() != e["sha256"]:
            bad.append(f"{rel}: {'missing on' if b is None else 'wrong bytes at'} {man['cdn']}{e['name']}")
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
            with cf.ThreadPoolExecutor(8) as ex:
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
        req = urllib.request.Request(a["url"], headers={"User-Agent": "vnciv-store"})

        def get():
            h = hashlib.sha256()
            with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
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
        web_push(dry="--dry-run" in args)
    elif cmd == "web-verify":
        bad = web_verify()
        print("\n".join(bad) or "every CDN copy matches")
        sys.exit(1 if bad else 0)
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
