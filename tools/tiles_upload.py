"""Upload the detailed grid's PMTiles archive to Cloudflare R2 (bucket vnciv-tiles, custom domain tiles.atlasvn.online).

    uv run python tools/tiles_upload.py --dry-run   # print what would run
    uv run python tools/tiles_upload.py --cors      # once: let the site read the bucket by range (CORS rules)
    uv run python tools/tiles_upload.py             # upload web/dev/h3/<archive> (name from data/stats/h3/manifest.json)
    uv run python tools/tiles_upload.py --check     # range-read the public URL and compare it with the local file
    … --promote   # a manifest's "pending" archive (a build not uploaded yet: the upload and --check take it) becomes
                  # its live "archive" once its public URL serves it by range, and web/data/data-licences.json
                  # is rebuilt (commit both); --live: act on the live one instead
    uv run python tools/tiles_upload.py --game ...  # the same for the role-play scenes: web/dev/game/<archive>, named
                                                    # in web/data/game/manifest.json (pipeline/build/game_city.py)
    uv run python tools/tiles_upload.py --country ...  # the role-play country layer: web/dev/country/<archive>, named
                                                       # in web/data/game/country.json (pipeline/build/game_country.py)
    uv run --with boto3 python tools/tiles_upload.py --streets ...  # C14 street detail: web/dev/streets/<archive>, named in
                                                       # web/data/game/streets.json (pipeline/build/game_streets.py)
    … --slice     # an archive over 500 MB (the CDN keeps none over 512 MB at its edge): writes "slice" into its manifest;
                  # the upload and --check then take it in slices of 256 MiB (pipeline/slices.py). Readers: --streets, --streets --heights, --country --fine
    … --country --fine ...     # the fine ground beside the country layer (country.json "fine")
    … --streets --heights ...  # the roads' heights beside the street archive they are made for (streets.json "heights")
    … --streets --streams ...  # the small waterways beside it (streets.json "streams", pipeline/build/game_streams.py)
    … --far ...   # the far city's blocks: web/dev/far/<archive>, named in web/data/game/far.json (game_fartiles.py)

An archive over wrangler's single-put limit (300 MiB; the streets archive is ~420 MB) goes up by R2's S3-compatible
multipart API instead (boto3: `uv run --with boto3 python tools/tiles_upload.py --streets`). Its keys come from the
environment only: R2_ACCESS_KEY_ID + R2_SECRET_ACCESS_KEY (an R2 API token's S3 pair), else derived from
CLOUDFLARE_API_TOKEN (access key = the token's id, secret = SHA-256 of the token, Cloudflare's documented rule); with
CLOUDFLARE_ACCOUNT_ID for the endpoint. A wrangler OAuth login alone cannot sign S3 requests. Nothing is printed of them.

Small archives run Cloudflare's wrangler CLI through npx (pinned below). Credentials never touch the repo: either run
`npx wrangler@4.169.0 login` once (OAuth, stored in your home folder), or export CLOUDFLARE_API_TOKEN (a token with
"Workers R2 Storage: Edit") and CLOUDFLARE_ACCOUNT_ID in the shell that runs this script.
The archive name carries its content hash, so it is uploaded as immutable (cached for a year); a rebuild makes a new
name and the manifest (web/data/h3.json, deployed with the site) points the browser at it. Old archives can be
deleted from the bucket once the site that uses the new manifest is live.
"""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline.slices import SLICE, WHOLE_MAX, slices  # noqa: E402
BUCKET = "vnciv-tiles"
WRANGLER = ["npx", "--yes", "wrangler@4.169.0"]
ORIGINS = ["https://atlasvn.online", "https://www.atlasvn.online", "https://zintaen.github.io",
           "http://127.0.0.1:8765", "http://localhost:8765"]
CORS = {"rules": [{"allowed": {"origins": ORIGINS, "methods": ["GET", "HEAD"], "headers": ["range", "if-match",
                                                                                          "if-none-match"]},
                   "exposeHeaders": ["ETag", "Content-Range", "Content-Length", "Accept-Ranges"],
                   "maxAgeSeconds": 86400}]}

# archive kind → (manifest naming it, local folder, the command that builds it)
ARCHIVES = {
    "h3": ("data/stats/h3/manifest.json", "web/dev/h3", "`uv run --group h3 python -m pipeline build h3grid`"),
    "game": ("web/data/game/manifest.json", "web/dev/game", "`uv run --group h3 python -m pipeline.build.game_city`"),
    "country": ("web/data/game/country.json", "web/dev/country",
                "`uv run --group h3 python -m pipeline.build.game_country`"),
    "streets": ("web/data/game/streets.json", "web/dev/streets",
                "`uv run --group h3 python -m pipeline.build.game_streets`"),
    "far": ("web/data/game/far.json", "web/dev/far",
            "`uv run --group h3 --with pillow python -m pipeline.build.game_fartiles`"),
}


# (the archives beside a kind's own, named in the same manifest: flag = its entry)
BESIDE = {"country": ("fine",), "streets": ("heights", "streams")}

PUT_MAX = 300 * 1024 * 1024  # wrangler r2 object put's limit (MAX_UPLOAD_SIZE_BYTES)
PART = 64 * 1024 * 1024  # multipart part size (R2: 5 MiB–5 GiB, all parts but the last the same size)


def s3_keys():
    """(access key id, secret, account id) from the environment, or exit with what is missing (never printed)."""
    acc = os.environ.get("CLOUDFLARE_ACCOUNT_ID")
    kid, sec = os.environ.get("R2_ACCESS_KEY_ID"), os.environ.get("R2_SECRET_ACCESS_KEY")
    tok = os.environ.get("CLOUDFLARE_API_TOKEN")
    if not (kid and sec) and tok:
        req = urllib.request.Request("https://api.cloudflare.com/client/v4/user/tokens/verify",
                                     headers={"Authorization": f"Bearer {tok}", "User-Agent": "vnciv-tiles-upload"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                kid = json.load(r)["result"]["id"]
        except Exception as e:
            sys.exit(f"CLOUDFLARE_API_TOKEN could not be verified ({type(e).__name__})")
        sec = hashlib.sha256(tok.encode()).hexdigest()
    if not (acc and kid and sec):
        sys.exit("multipart upload needs CLOUDFLARE_ACCOUNT_ID and either R2_ACCESS_KEY_ID + R2_SECRET_ACCESS_KEY or "
                 "CLOUDFLARE_API_TOKEN (Workers R2 Storage: Edit) in the environment")
    return kid, sec, acc


def multipart(path, key, size, dry):
    """Upload path to r2://BUCKET/key in PART-sized parts (S3 multipart; aborted on any failure)."""
    n = -(-size // PART)
    print(f"$ multipart upload r2://{BUCKET}/{key}: {n} parts of {PART >> 20} MiB "
          "(content-type application/vnd.pmtiles, cache-control public, max-age=31536000, immutable)")
    if dry:
        return
    try:
        import boto3
    except ImportError:
        sys.exit("multipart needs boto3: uv run --with boto3 python tools/tiles_upload.py ...")
    kid, sec, acc = s3_keys()
    s3 = boto3.client("s3", endpoint_url=f"https://{acc}.r2.cloudflarestorage.com", aws_access_key_id=kid,
                      aws_secret_access_key=sec, region_name="auto")
    up = s3.create_multipart_upload(Bucket=BUCKET, Key=key, ContentType="application/vnd.pmtiles",
                                    CacheControl="public, max-age=31536000, immutable")["UploadId"]
    parts = []
    try:
        with open(path, "rb") as f:
            for i in range(1, n + 1):
                body = f.read(PART)
                for k in range(4):
                    try:
                        et = s3.upload_part(Bucket=BUCKET, Key=key, UploadId=up, PartNumber=i, Body=body)["ETag"]
                        break
                    except Exception as e:
                        if k == 3:
                            raise
                        print(f"  part {i}: {type(e).__name__}, again", flush=True)
                parts.append({"PartNumber": i, "ETag": et})
                print(f"  part {i}/{n} up", flush=True)
        s3.complete_multipart_upload(Bucket=BUCKET, Key=key, UploadId=up, MultipartUpload={"Parts": parts})
    except BaseException:
        s3.abort_multipart_upload(Bucket=BUCKET, Key=key, UploadId=up)
        raise
    h = s3.head_object(Bucket=BUCKET, Key=key)
    if h["ContentLength"] != size:
        sys.exit(f"uploaded size {h['ContentLength']} != {size}")
    print(f"done: {size:,} bytes")


def promote(man_path, pend, web=ROOT / "web" / "data"):
    """The pending manifest becomes the live one, and the licence catalog (pipeline.licences, as `python -m
    pipeline.licences` writes it) is rebuilt over web: a file's credits follow its live sources (the v2 street tiles
    add Google Open Buildings)."""
    sys.path.insert(0, str(ROOT))
    from pipeline import licences
    man_path.write_text(json.dumps(pend, indent=1, ensure_ascii=False) + "\n")
    (web / "data-licences.json").write_text(json.dumps(licences.build(web), ensure_ascii=False, separators=(",", ":"), allow_nan=False))


def range_ok(arc, path):
    """Every file the archive is on the store answers a range read (slices: each of them)."""
    return all([part_ok(arc["url"].replace(arc["file"], f), path, at, n) for f, at, n in slices(arc)])


def part_ok(url, path, at, size):
    """Range-read the first 16 kB of one public file, bytes at..at+size of the archive: 206, a PMTiles header at its start, the local file's bytes, its size."""
    head = None
    if path.exists():
        with open(path, "rb") as f:
            f.seek(at)
            head = f.read(min(16384, size))
    req = urllib.request.Request(url, headers={"Range": "bytes=0-16383", "Origin": ORIGINS[0],
                                                      "User-Agent": "vnciv-tiles-check"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            body, cr = r.read(), r.headers.get("Content-Range") or ""
            print(r.status, cr, "CORS:", r.headers.get("Access-Control-Allow-Origin"), "edge:", r.headers.get("CF-Cache-Status"))
    except Exception as e:
        print(url, type(e).__name__, getattr(e, "code", ""))
        return False
    return r.status == 206 and (at > 0 or body[:7] == b"PMTiles") and (head is None or body == head) and cr.endswith(f"/{size}")


def run(cmd, dry):
    print("$", " ".join(cmd))
    if not dry:
        subprocess.run(cmd, check=True)


def put(name, file, dry):
    run(WRANGLER + ["r2", "object", "put", f"{BUCKET}/{name}", "--file", file, "--remote", "--content-type", "application/vnd.pmtiles",
                    "--cache-control", "public, max-age=31536000, immutable"], dry)


def main(args):
    if {"-h", "--help"} & set(args):
        print(__doc__)
        return
    known = {f"--{k}" for k in ("dry-run", "cors", "check", "promote", "live", "slice", "multipart", *ARCHIVES, *(k for v in BESIDE.values() for k in v))}
    if odd := [a for a in args if a not in known]:  # (before anything is sent: an unknown word used to mean "upload h3")
        sys.exit(f"unknown: {' '.join(odd)}; see --help")
    dry = "--dry-run" in args
    kind = next((k for k in ("streets", "country", "game", "far") if f"--{k}" in args), "h3")
    manifest, folder, build = ARCHIVES[kind]
    man = json.loads((ROOT / manifest).read_text())
    pend = man.get("pending") if "--live" not in args else None  # (a built archive not live yet: upload, check, promote)
    entry = "archive"
    for of, k in ((q, k) for q, v in BESIDE.items() for k in v):
        if f"--{k}" in args:
            if kind != of:
                sys.exit(f"--{k} goes with --{of}")
            if "--promote" in args:
                sys.exit(f"--promote takes the whole manifest, {k} with it")
            entry = k
    arc = (pend or man).get(entry) or sys.exit(f"{manifest} names no {entry}")
    if entry == "heights" and arc.get("of") != (pend or man)["archive"]["file"]:
        print(f"note: {arc['file']} is made for {arc.get('of')}, the page reads it with that street archive alone")
    path = ROOT / folder / arc["file"]
    if "--cors" in args:
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump(CORS, f, indent=1)
        print(json.dumps(CORS, indent=1))
        run(WRANGLER + ["r2", "bucket", "cors", "set", BUCKET, "--file", f.name, "--force"], dry)
        os.unlink(f.name)
        return
    if "--slice" in args:
        if kind != "streets" and entry != "fine":
            sys.exit("only the readers of the streets (web/js/ext/game/detail/archive.js) and of the fine ground (country.js fineHeights) take slices")
        arc["slice"] = SLICE
        (ROOT / manifest).write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
        print(f"{manifest}: {arc['file']} goes up as {len(slices(arc))} files; now the upload, --check, then commit")
        return
    if "--promote" in args:  # the pending archive is up and readable by range: it becomes the live one
        if not pend:
            sys.exit(f"{manifest} has no pending archive")
        if not range_ok(arc, path):
            sys.exit(f"{arc['url']} does not serve the pending archive yet: upload it first")
        promote(ROOT / manifest, pend)
        if kind in ("streets", "country"):
            from pipeline.street.level import follow
            follow()
        print(f"{manifest}: archive {man['archive']['file']} -> {arc['file']}; web/data/data-licences.json rebuilt "
              f"(its credits follow the new sources), level.json counted anew: commit them and deploy")
        return
    if "--check" in args:
        ok = range_ok(arc, path)
        print("OK" if ok else "MISMATCH")
        sys.exit(0 if ok else 1)
    if not path.exists():
        sys.exit(f"{path} is missing: build it with {build}")
    if arc["bytes"] > WHOLE_MAX and not arc.get("slice"):
        sys.exit(f"{arc['file']} is {arc['bytes'] / 1e6:.0f} MB: the CDN keeps nothing over 512 MB at its edge; run --slice first")
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != arc["sha256"] or len(data) != arc["bytes"]:
        sys.exit(f"the archive does not match its manifest: rebuild it with {build}")
    print(f"{arc['file']}: {len(data) / 1e6:.1f} MB → r2://{BUCKET}/{arc['file']} ({arc['url']})")
    if arc.get("slice"):
        for f, at, n in slices(arc):
            with tempfile.NamedTemporaryFile(suffix=".pmtiles") as t:
                t.write(data[at:at + n])
                t.flush()
                put(f, t.name, dry)
        return
    if len(data) > PUT_MAX or "--multipart" in args:
        del data
        multipart(path, arc["file"], path.stat().st_size, dry)
        return
    put(arc["file"], str(path), dry)


if __name__ == "__main__":
    main(sys.argv[1:])
