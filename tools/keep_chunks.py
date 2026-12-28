"""The live build's js/chunks go along in the next deploy, so that a tab opened before it can still load a part it had not asked for yet
(Cloudflare serves only the files of the newest deploy; a chunk's name is the hash of its content, so old and new never clash).

    python3 tools/keep_chunks.py https://atlasvn.online/ dist      # pages.yml, after the smoke test, before the deploy

It follows the live pages' own imports: only what the build live now refers to is taken, so never more than one build back.
Exits 1 when a piece could not be fetched (what came is kept): the deploy goes on without it.
"""
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urljoin

PAGES = ("", "travel")
CHUNK = re.compile(r"js/chunks/[\w.-]+\.js")


def get(url):
    for wait in (1, 4, None):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "vnciv-deploy"}), timeout=30) as r:
                if "html" in r.headers.get("Content-Type", "") and url.endswith(".js"):
                    raise ValueError("a page, not a script")
                return r.read()
        except (OSError, ValueError):
            if wait is None:
                raise
            time.sleep(wait)


def refs(url, text, base):
    """The scripts of this site that a page or a script names: src/href="js/…", import … from "./…js", import("../…js")."""
    found = re.findall(r'(?:src|href)="(js/[^"?]+\.js)"', text) if not url.endswith(".js") else re.findall(r"""(?:\bfrom|\bimport\(?)\s*["'`](\.{1,2}/[\w./-]+\.js)["'`]""", text)
    return {u for u in (urljoin(url, f) for f in found) if u.startswith(base + "js/")}


def keep(base, out, fetch=get, workers=8):
    """→ (files kept, their bytes, [what failed])"""
    todo, seen, n, size, bad = {base + p for p in PAGES}, set(), 0, 0, []
    with ThreadPoolExecutor(workers) as ex:
        while todo:
            seen |= todo
            urls = sorted(todo)
            todo = set()
            for url, job in [(u, ex.submit(fetch, u)) for u in urls]:
                try:
                    data = job.result()
                except Exception as e:  # noqa: BLE001 (one lost piece leaves the others)
                    bad.append(f"{url}: {e}")
                    continue
                todo |= refs(url, data.decode("utf-8", "replace"), base) - seen
                rel = url[len(base):]
                if CHUNK.fullmatch(rel) and not (Path(out) / rel).exists():
                    p = Path(out) / rel
                    p.parent.mkdir(parents=True, exist_ok=True)
                    p.write_bytes(data)
                    n, size = n + 1, size + len(data)
    return n, size, bad


if __name__ == "__main__":
    t0 = time.time()
    n, size, bad = keep(sys.argv[1], sys.argv[2])
    print(f"keep_chunks: {n} chunks of the live build kept, {size / 1e6:.1f} MB, {time.time() - t0:.0f} s", *bad, sep="\n  not kept: ")
    sys.exit(1 if bad or not n else 0)
