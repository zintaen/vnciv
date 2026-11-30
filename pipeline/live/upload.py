"""Upload every .json under OUT_DIR to the public Storage bucket `vnciv-weather` through the Edge Function
`vnciv-weather-upload` (supabase/functions/vnciv-weather-upload), which checks a single-purpose token and the object
name and writes with its own key. The workflow never holds the project's service-role key (the project is shared).

    VNCIV_WEATHER_TOKEN=… python3 pipeline/live/upload.py OUT_DIR

The token is read from the environment only (a GitHub secret in the workflow) and never printed. The function URL
can be changed with WEATHER_UPLOAD_URL. Exit 1 if any upload failed.
"""
from __future__ import annotations

import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

URL = "https://lvnzcwjxreamelewdwql.supabase.co/functions/v1/vnciv-weather-upload"
MAX_BYTES = 1_000_000  # the function's cap (index.ts MAX_BYTES): a bigger file is refused here, its last good copy stays


def main(out_dir: Path) -> int:
    url = os.environ.get("WEATHER_UPLOAD_URL") or URL
    token = os.environ["VNCIV_WEATHER_TOKEN"].strip()
    failed = 0
    files = sorted(out_dir.rglob("*.json"))
    for f in files:
        rel = f.relative_to(out_dir).as_posix()
        if f.stat().st_size > MAX_BYTES:
            failed = 1
            print(f"{rel}: FAILED {f.stat().st_size} bytes > {MAX_BYTES} (not sent)", file=sys.stderr)
            continue
        req = urllib.request.Request(f"{url}?name={urllib.parse.quote(rel)}", data=f.read_bytes(), method="POST",
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                print(f"{rel}: {r.status}")
        except urllib.error.HTTPError as err:
            failed = 1
            print(f"{rel}: FAILED HTTP {err.code} {err.read()[:300]!r}", file=sys.stderr)
        except OSError as err:
            failed = 1
            print(f"{rel}: FAILED {err}", file=sys.stderr)
    if not files:
        print("nothing to upload")
    return failed


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1] if len(sys.argv) > 1 else "out")))
