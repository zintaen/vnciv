"""Weekly link-health check (.github/workflows/freshness.yml): HEAD every external URL in web/data (photos.json's
Commons thumbnails and file pages when present, source homepages, article links, ...) and list the broken ones.
Nothing is downloaded or changed.

    python3 tools/check_links.py                  # print the table
    python3 tools/check_links.py --out links.md   # also write the issue body; prints the number of broken links
    python3 tools/check_links.py --inside         # only the documents' links to files of the repository: nothing is asked on the network

Polite: one request at a time per host with a pause between them (a few hosts in parallel), a plain User-Agent with
no personal data, HEAD first (a ranged GET of 1 byte only where a server refuses HEAD). API queries and big downloads
(registry files: zip, tif, ...) are skipped: the pipeline fetches those and fails loudly itself. A host with more
than --per-host URLs is sampled, a different sample each ISO week, so all of them are covered over a few weeks.
Broken = 404 / 410 / no such host. Other errors (403, 429, 5xx, timeouts) are listed as "unsure", not counted.
"""
import argparse
import concurrent.futures as cf
import datetime as dt
import hashlib
import json
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "web" / "data"
UA = {"User-Agent": "vnciv-link-check/1.0 (open-data atlas; weekly link check)"}
SKIP_PATH = re.compile(r"\.(zip|gz|tif|tiff|nc|pbf|parquet|csv|xlsx?|shp|geojson|json|pmtiles|7z)$|/api[/.]|/sparql|/interpreter", re.I)
SKIP_DIRS = {"lens"}


def urls_in_data(data=DATA):
    """{url: sorted files it appears in} for every http(s) string in the data files."""
    found = defaultdict(set)

    def walk(o, f):
        if isinstance(o, dict):
            for v in o.values():
                walk(v, f)
        elif isinstance(o, list):
            for v in o:
                walk(v, f)
        elif isinstance(o, str) and "http" in o:
            for u in re.findall(r"https?://[^\s<>\"]+", o):  # (also links inside a sentence or a citation)
                u = u.rstrip(".,;:'")
                while u.endswith(")") and u.count("(") < u.count(")"):  # "(see https://x/a_(b))" keeps a_(b)
                    u = u[:-1].rstrip(".,;:'")
                found[u].add(f)
    for p in sorted(data.rglob("*.json")):
        if p.name == "lenses_index.json" or set(p.relative_to(data).parts[:-1]) & SKIP_DIRS:
            continue
        walk(json.loads(p.read_text(encoding="utf-8")), p.relative_to(data).as_posix())
    return {u: sorted(fs) for u, fs in found.items() if not SKIP_PATH.search(urllib.parse.urlsplit(u).path) and "?" not in u}


def inside(root=DATA.parent.parent):
    """(number of links, [(document, link)] whose file is not there) of the documents git holds; code in them is left out"""
    n, bad = 0, []
    for f in subprocess.run(["git", "ls-files", "-z", "*.md"], cwd=root, capture_output=True, text=True, check=True).stdout.split("\0")[:-1]:
        for u in re.findall(r"\]\(<?([^)\s>]+)", re.sub(r"```.*?```|`[^`\n]*`", "", (root / f).read_text(encoding="utf-8"), flags=re.S)):
            if not re.match(r"[a-z]+:|#|//", u, re.I):
                n, p = n + 1, urllib.parse.unquote(re.split("[?#]", u)[0])
                if not (root / p[1:] if p[0] == "/" else (root / f).parent / p).exists():
                    bad.append((f, u))
    return n, bad


def pick(urls, per_host, week):
    """At most per_host URLs per host: photos.json's first, the rest in a stable order that changes every week."""
    by = defaultdict(list)
    for u, fs in urls.items():
        by[urllib.parse.urlsplit(u).netloc].append(u)
    out = {}
    for host, us in by.items():
        us.sort(key=lambda u: ("photos.json" not in urls[u], hashlib.sha1(f"{week}{u}".encode()).hexdigest()))
        out[host] = us[:per_host]
    return out


def check(url, timeout):
    """(status or error text, broken?)"""
    for method, extra in (("HEAD", {}), ("GET", {"Range": "bytes=0-0"})):
        try:
            req = urllib.request.Request(urllib.parse.quote(url, safe=":/?#[]@!$&'()*+,;=%~"), method=method, headers={**UA, **extra})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, False
        except urllib.error.HTTPError as e:
            if e.code in (404, 410):
                return e.code, True
            if method == "HEAD" and e.code in (400, 403, 405, 501):
                continue  # some servers refuse HEAD: try a 1-byte GET
            return e.code, None
        except urllib.error.URLError as e:
            gone = any(x in str(e.reason) for x in ("Name or service not known", "nodename nor servname", "No address associated"))
            return str(e.reason)[:60], True if gone else None
        except Exception as e:  # timeouts, resets
            return type(e).__name__, None
    return "refused", None


def run_host(us, pause, timeout):
    out = []
    for i, u in enumerate(us):
        if i:
            time.sleep(pause)
        out.append((u, *check(u, timeout)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out")
    ap.add_argument("--per-host", type=int, default=150)
    ap.add_argument("--hosts", type=int, default=8, help="hosts checked in parallel")
    ap.add_argument("--pause", type=float, default=1.0, help="seconds between two requests to one host")
    ap.add_argument("--timeout", type=float, default=20)
    ap.add_argument("--inside", action="store_true", help="only links to files of the repository, off the network")
    a = ap.parse_args()
    if a.inside:
        n, bad = inside()
        print(*(f"  NO {f}: {u}" for f, u in bad), f"{n} links inside, {len(bad)} broken", sep="\n")
        return 1 if bad else 0
    urls = urls_in_data()
    week = "%d-%02d" % dt.date.today().isocalendar()[:2]
    hosts = pick(urls, a.per_host, week)
    res = []
    with cf.ThreadPoolExecutor(a.hosts) as ex:
        for r in ex.map(lambda us: run_host(us, a.pause, a.timeout), hosts.values()):
            res += r
    broken = [r for r in res if r[2] is True]
    unsure = [r for r in res if r[2] is None]
    row = lambda u, s: f"| {s} | <{u}> | {', '.join(urls[u])} |"
    lines = [f"Checked {len(res)} of {len(urls)} external links in web/data ({len(hosts)} hosts, week {week}): "
             f"**{len(broken)} broken**, {len(unsure)} unsure (blocked, rate-limited or timed out; not counted).", ""]
    if broken:
        lines += ["### Broken", "", "| Status | URL | In |", "|---|---|---|", *(row(u, s) for u, s, _ in broken), ""]
    if unsure:
        lines += ["<details><summary>Unsure</summary>", "", "| Status | URL | In |", "|---|---|---|", *(row(u, s) for u, s, _ in unsure), "", "</details>"]
    body = "\n".join(lines)
    if a.out:
        Path(a.out).write_text(body + "\n")
        print(len(broken))
    else:
        print(body)


if __name__ == "__main__":
    sys.exit(main())
