"""Upload the detailed grid's PMTiles archive to Cloudflare R2 (bucket vnciv-tiles, custom domain tiles.atlasvn.online).

    uv run python tools/tiles_upload.py --dry-run   # print what would run
    uv run python tools/tiles_upload.py --cors      # once: let the site read the bucket by range (CORS rules)
    uv run python tools/tiles_upload.py             # upload web/dev/h3/<archive> (name from data/stats/h3/manifest.json)
    uv run python tools/tiles_upload.py --check     # range-read the public URL and compare it with the local file
    uv run python tools/tiles_upload.py --game ...  # the same for the role-play scenes: web/dev/game/<archive>, named
                                                    # in web/data/game/manifest.json (pipeline/build/game_city.py)
    uv run python tools/tiles_upload.py --country ...  # the role-play country layer: web/dev/country/<archive>, named
                                                       # in web/data/game/country.json (pipeline/build/game_country.py)
    uv run python tools/tiles_upload.py --streets ...  # C14 street detail: web/dev/streets/<archive>, named in
                                                       # web/data/game/streets.json (pipeline/build/game_streets.py)

It runs Cloudflare's wrangler CLI through npx (pinned below). Credentials never touch the repo: either run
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
}


def run(cmd, dry):
    print("$", " ".join(cmd))
    if not dry:
        subprocess.run(cmd, check=True)


def main(args):
    dry = "--dry-run" in args
    kind = "streets" if "--streets" in args else "country" if "--country" in args else "game" if "--game" in args else "h3"
    manifest, folder, build = ARCHIVES[kind]
    man = json.loads((ROOT / manifest).read_text())
    arc = man["archive"]
    path = ROOT / folder / arc["file"]
    if "--cors" in args:
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump(CORS, f, indent=1)
        print(json.dumps(CORS, indent=1))
        run(WRANGLER + ["r2", "bucket", "cors", "set", BUCKET, "--file", f.name, "--force"], dry)
        os.unlink(f.name)
        return
    if "--check" in args:
        head = path.read_bytes()[:16384] if path.exists() else None
        req = urllib.request.Request(arc["url"], headers={"Range": "bytes=0-16383", "Origin": ORIGINS[0],
                                                          "User-Agent": "vnciv-tiles-check"})
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read()
            print(r.status, r.headers.get("Content-Range"), "CORS:", r.headers.get("Access-Control-Allow-Origin"))
        ok = r.status == 206 and body[:7] == b"PMTiles" and (head is None or body == head)
        print("OK" if ok else "MISMATCH")
        sys.exit(0 if ok else 1)
    if not path.exists():
        sys.exit(f"{path} is missing: build it with {build}")
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != arc["sha256"] or len(data) != arc["bytes"]:
        sys.exit(f"the archive does not match its manifest: rebuild it with {build}")
    print(f"{arc['file']}: {len(data) / 1e6:.1f} MB → r2://{BUCKET}/{arc['file']} ({arc['url']})")
    run(WRANGLER + ["r2", "object", "put", f"{BUCKET}/{arc['file']}", "--file", str(path), "--remote",
                    "--content-type", "application/vnd.pmtiles",
                    "--cache-control", "public, max-age=31536000, immutable"], dry)


if __name__ == "__main__":
    main(sys.argv[1:])
