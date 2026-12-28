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
    """Range-read the first 16 kB of the archive's public URL: 206, a PMTiles header, the local file's bytes, its size."""
    head = path.read_bytes()[:16384] if path.exists() else None
    req = urllib.request.Request(arc["url"], headers={"Range": "bytes=0-16383", "Origin": ORIGINS[0],
                                                      "User-Agent": "vnciv-tiles-check"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            body, cr = r.read(), r.headers.get("Content-Range") or ""
            print(r.status, cr, "CORS:", r.headers.get("Access-Control-Allow-Origin"))
    except Exception as e:
        print(arc["url"], type(e).__name__, getattr(e, "code", ""))
        return False
    return r.status == 206 and body[:7] == b"PMTiles" and (head is None or body == head) and cr.endswith(f"/{arc['bytes']}")


def run(cmd, dry):
    print("$", " ".join(cmd))
    if not dry:
        subprocess.run(cmd, check=True)


def main(args):
    dry = "--dry-run" in args
    kind = next((k for k in ("streets", "country", "game", "far") if f"--{k}" in args), "h3")
    manifest, folder, build = ARCHIVES[kind]
    man = json.loads((ROOT / manifest).read_text())
    pend = man.get("pending") if "--live" not in args else None  # (a built archive not live yet: upload, check, promote)
    arc = (pend or man)["archive"]
    path = ROOT / folder / arc["file"]
    if "--cors" in args:
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump(CORS, f, indent=1)
        print(json.dumps(CORS, indent=1))
        run(WRANGLER + ["r2", "bucket", "cors", "set", BUCKET, "--file", f.name, "--force"], dry)
        os.unlink(f.name)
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
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != arc["sha256"] or len(data) != arc["bytes"]:
        sys.exit(f"the archive does not match its manifest: rebuild it with {build}")
    print(f"{arc['file']}: {len(data) / 1e6:.1f} MB → r2://{BUCKET}/{arc['file']} ({arc['url']})")
    if len(data) > PUT_MAX or "--multipart" in args:
        del data
        multipart(path, arc["file"], path.stat().st_size, dry)
        return
    run(WRANGLER + ["r2", "object", "put", f"{BUCKET}/{arc['file']}", "--file", str(path), "--remote",
                    "--content-type", "application/vnd.pmtiles",
                    "--cache-control", "public, max-age=31536000, immutable"], dry)


if __name__ == "__main__":
    main(sys.argv[1:])
