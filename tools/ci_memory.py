"""CI's memory gate: the memory checks of the regress suite (its `cmd` checks: tools/perf_heap.py with each path's
arguments), measured with HEAD's perf_heap.py on HEAD's web/ and on MAIN's web/, then compared.

    uv run --no-project --with playwright==1.65.2 python tools/ci_memory.py measure HEAD_DIR TREE_DIR OUT.json [--runs N] [--part k/K]
    python3 tools/ci_memory.py compare [--baseline TEXT] head-*.json main-*.json
    python3 tools/ci_memory.py key MAIN_SHA | histkey
    python3 tools/ci_memory.py history HIST.json MAIN_SHA main-*.json

key: the cache key of main's figures (memory-main.yml stores them on each push to main; a pull request's run restores
them and measures head only): main's commit and a hash of what the figures depend on besides the tree (the scripts,
the memory checks' commands, the Playwright version). Any change there misses the cache: main is measured again.

measure: HEAD_DIR's checks and perf_heap.py against TREE_DIR's web/ (served on a local port). Each check's --runs N
journeys (default: the check's own) are dealt over K parts, journey j to part j % K, so K runners share every check
evenly (direct entry ~8 min a journey on a runner, from the map ~2); part k runs its journeys one perf_heap process
each and records each journey's figures. A fixed `--churn N` in a check is left out (the comparison with main replaces
it). Head and main run on identical runners; main's figures may come from the push to main (memory-main.yml).
compare: pools each check's journeys over the parts, then fails HEAD when a journey errored (a page error, a hang, a
crash) or by perf_heap's own rule on the pool: the median memory B over its budget, the median GPU over its budget (the
check's --budget / --gpu-budget: the role-play's desktop 3072 / 2048 MB, owner 2026-12-08), and churn (c), the mean of the journeys (#118), over main's by more than CHURN_NOISE. Main's churn is
the median of this main's mean and those of the last pushes to main (--history: memory-main.yml keeps each push's mean,
the last HIST_N, under histkey; one main measurement's mean moved ±15 % on the same code, 250-329 MB). Prints a table,
also to $GITHUB_STEP_SUMMARY, with where main's figures came from (--baseline).
"""
import json
import os
import re
import socket
import statistics
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

CHURN_NOISE = 1.10  # head's churn may be up to 10 % over main's (the spread of means between runners)
CHURN_ACCEPTED = ("adbea18069e008361027e7d9683047b459e27946", "direct entry", 1.60)  # (main, words in the check's name, factor): for release 2026.12.8 only (owner, 2026-12-31). It ends by itself:
# once that release is main, or against any other main, 1.10 holds again; entering from the map is held to 1.10 all along.
# Held against release 2026.12.6 since it is main (merge 9f6938bb7, 2026-12-28): its streets, people and physics ask for more than the main before it,
# and the owner accepted that once. On a runner: direct entry 1592 MB, from the map 987 MB, so 1751 and 1086 MB are the most a later release may ask for.
# The factor and the median rule are as they were. The median starts anew from that main: histkey hashes this file, so the figures of the mains before it are left behind.
HIST_N = 7  # main's churn: the median of up to this many measurements of main (this one and the last pushes')
PORT = 8790
RUN = re.compile(r"^run \d+/\d+: memory B ([\d.]+) · GPU ([\d.]+) · churn \(c\) ([\d.]+)", re.M)
ERRS = re.compile(r"errors: (\[.*\])$", re.M)
BUDGETS = re.compile(r"memory B [\d.]+ MB \(budget ([\d.]+)\) · GPU [\d.]+ MB \(budget ([\d.]+)\)")


KEYED = ["tools/perf_heap.py", "tools/ci_memory.py", "tools/regress/__init__.py", "tools/regress/common.py", "tools/ci_browser.sh",
         ".github/workflows/memory-main.yml", ".github/workflows/gates.yml"]  # (head and main measured alike)


def key(main_sha, root=Path(__file__).resolve().parent.parent, prefix="memory-main"):
    """prefix-SHA-hash; histkey (main_sha None): memory-hist-hash, the history's (one per push: memory-hist-hash-SHA)."""
    import hashlib
    sys.path.insert(0, str(root / "tools"))
    from regress.runner import checks
    h = hashlib.sha256((os.environ.get("PW", "") + "\0" + os.environ.get("CI_RUNNER_OS", "")).encode())
    for f in KEYED:
        h.update((root / f).read_bytes())
    h.update(json.dumps([[c["name"], c["cmd"]] for c in checks() if c.get("cmd") and "perf_heap" in c["cmd"][0]]).encode())
    return f"{prefix}-{main_sha}-{h.hexdigest()[:16]}" if main_sha else f"{prefix}-{h.hexdigest()[:16]}"


def history(path, sha, files):
    """Appends main's churn means (main-*.json pooled) for commit sha to the history file: {check: [[sha, mean], …]},
    the last HIST_N per check."""
    p = Path(path)
    h = json.loads(p.read_text()) if p.exists() else {}
    for name, r in pool(files).items():
        if r["runs"] and not r["err"]:
            rows = [x for x in h.get(name, []) if x[0] != sha] + [[sha, round(statistics.mean(x[2] for x in r["runs"]), 1)]]
            h[name] = rows[-HIST_N:]
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(h))
    return 0


def journeys(out, rc):
    """perf_heap's output → ([[memory B, GPU, churn] per journey], [B budget, GPU budget] or None, error or None)."""
    runs = [[float(x) for x in m] for m in RUN.findall(out)]
    b = BUDGETS.search(out)
    budget = [float(b[1]), float(b[2])] if b else None
    bad = [e for e in ERRS.findall(out) if e != "[]"]
    err = (f"page errors {bad[0][:200]}" if bad else f"perf_heap exit {rc}" if rc not in (0, 1) or not runs or not budget
           else None)
    if rc == 1 and not err and all(r[0] <= budget[0] and r[1] <= budget[1] for r in runs):
        err = "perf_heap exit 1 within its budgets"  # (a failure the figures do not explain)
    return runs, budget, err


def _free_port():
    while True:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        if port != 8787:
            return port


def _start_server(tree):
    lock_path = Path(tempfile.gettempdir()) / "vnciv-ci-mem-port.lock"
    with open(lock_path, "w") as lf:
        try:
            import fcntl
            fcntl.flock(lf, fcntl.LOCK_EX)
        except ImportError:
            pass
        port = _free_port()
        srv = subprocess.Popen([sys.executable, "-m", "pipeline", "serve", str(port)], cwd=tree, stdout=subprocess.DEVNULL)
        for _ in range(120):
            if srv.poll() is not None:
                port = _free_port()
                srv = subprocess.Popen([sys.executable, "-m", "pipeline", "serve", str(port)], cwd=tree, stdout=subprocess.DEVNULL)
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/index.html", timeout=5).close()
                return srv, port
            except OSError:
                time.sleep(0.2)
    srv.terminate()
    raise RuntimeError(f"pipeline serve did not start on port {port}")


def measure(head, tree, out_path, runs=None, part="0/1"):
    sys.path.insert(0, str(head / "tools"))
    from regress.runner import checks
    k, K = map(int, part.split("/"))
    res = {}
    srv, port = _start_server(tree)
    base = f"http://127.0.0.1:{port}/"
    try:
        for c in (x for x in checks() if x.get("cmd") and "perf_heap" in x["cmd"][0]):
            args, own = list(c["cmd"][1:]), 1
            for opt in ("--churn", "--runs"):
                if opt in args:
                    i = args.index(opt)
                    own = int(args[i + 1]) if opt == "--runs" else own
                    del args[i:i + 2]
            n = int(runs) if runs else own
            mine = [j for j in range(n) if j % K == k]
            rec = res[c["name"]] = {"runs": [], "budget": None, "err": None, "s": 0}
            for j in mine:
                t = time.time()
                p = subprocess.run([sys.executable, str(head / c["cmd"][0]), base, *args, "--runs", "1"], cwd=head,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=3600)
                print(f"--- {c['name']} journey {j + 1}/{n}\n{p.stdout}", flush=True)
                got, budget, err = journeys(p.stdout, p.returncode)
                rec["runs"] += got
                rec["budget"] = rec["budget"] or budget
                rec["err"] = rec["err"] or err
                rec["s"] += round(time.time() - t)
    finally:
        srv.terminate()
    Path(out_path).write_text(json.dumps(res))
    for name, r in res.items():
        if r["err"]:
            print(f"::error::{name}: {r['err']}", flush=True)
    return int(Path(out_path).name.startswith("head") and any(r["err"] for r in res.values()))  # (red where it broke, not in the comparison alone; main's own is no fault of the head)


def pool(files):
    """{check: {"runs": every journey, "budget", "err", "s"}} over the parts."""
    out = {}
    for f in files:
        for name, r in json.loads(Path(f).read_text()).items():
            o = out.setdefault(name, {"runs": [], "budget": None, "err": None, "s": 0})
            o["runs"] += r["runs"]
            o["budget"] = o["budget"] or r["budget"]
            o["err"] = o["err"] or r["err"]
            o["s"] += r["s"]
    return out


def compare(files, baseline="measured in this run", hist=None, main_sha=None):
    """head-*.json and main-*.json (by file name), matched by check name; hist: history() of the pushes to main;
    main_sha: the main head is held against. Churn over CHURN_NOISE fails, but for CHURN_ACCEPTED's one main and check up to that factor."""
    hist = json.loads(Path(hist).read_text()) if hist and Path(hist).exists() else {}
    head = pool(f for f in files if Path(f).name.startswith("head"))
    main = pool(f for f in files if Path(f).name.startswith("main"))
    med = lambda r, i: round(statistics.median(x[i] for x in r["runs"]), 1) if r["runs"] else None  # noqa: E731
    churn = lambda r: round(statistics.mean(x[2] for x in r["runs"]), 1) if r["runs"] else None  # noqa: E731
    rows, fail = [], False
    for name, h in head.items():
        m = main.get(name, {"runs": [], "budget": None, "err": None, "s": None})
        why, note = [h["err"]] if h["err"] else [], None
        hb, hg, hc, mc = med(h, 0), med(h, 1), churn(h), churn(m)
        past = [c for s, c in hist.get(name, []) if s != main_sha][-(HIST_N - 1):] if mc is not None else []
        mc = round(statistics.median([mc, *past]), 1) if past else mc  # (main's churn: robust to one low measurement)
        if not h["runs"]:
            why.append("no journey measured")
        elif h["budget"]:
            if hb > h["budget"][0]:
                why.append(f"memory B {hb} > {h['budget'][0]:g}")
            if hg > h["budget"][1]:
                why.append(f"GPU {hg} > {h['budget'][1]:g}")
        if hc is not None and mc is not None and hc > mc * CHURN_NOISE:
            over = f"churn {hc:.0f} > main {mc:.0f} x {CHURN_NOISE}"
            if main_sha == CHURN_ACCEPTED[0] and CHURN_ACCEPTED[1] in name and hc <= mc * CHURN_ACCEPTED[2]:
                note = f"{over}: accepted by the owner up to x {CHURN_ACCEPTED[2]}, against this main only"
            else:
                why.append(over)
        fail |= bool(why)
        said = "; ".join([*why, *([note] if note else [])]) or "ok"
        rows.append(f"| {name} | {len(h['runs'])} / {len(m['runs'])} | {hb} / {med(m, 0)} | {hg} / {med(m, 1)} | {hc} / {mc}{f' (median of {len(past) + 1})' if past else ''} | {h['s']} / {m['s']} s | {said} |")
    table = "\n".join([f"main's figures: {baseline}", "",
                       "| check | journeys head / main | memory B MB (median) | GPU MB (median) | churn (c) MB (mean) | time | result |",
                       "|---|---|---|---|---|---|---|", *rows])
    print(table)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write("### Memory gate (head vs main)\n\n" + table + "\n")
    return 1 if fail or not head else 0


def main(argv):
    opt = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d  # noqa: E731
    if argv and argv[0] == "measure":
        return measure(Path(argv[1]).resolve(), Path(argv[2]).resolve(), argv[3], opt("--runs"), opt("--part", "0/1"))
    if argv and argv[0] == "key":
        print(key(argv[1]))
        return 0
    if argv and argv[0] == "histkey":
        print(key(None, prefix="memory-hist"))
        return 0
    if argv and argv[0] == "history":
        return history(argv[1], argv[2], argv[3:])
    if argv and argv[0] == "compare":
        files = [a for i, a in enumerate(argv[1:], 1) if not a.startswith("--") and argv[i - 1] not in ("--baseline", "--history", "--main")]
        return compare(files, opt("--baseline", "measured in this run"), opt("--history"), opt("--main"))
    sys.exit(__doc__)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
