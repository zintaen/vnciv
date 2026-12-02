"""CI's memory gate: the phone memory checks of the regress suite (its `cmd` checks: tools/perf_heap.py with each path's
arguments), measured with HEAD's perf_heap.py on HEAD's web/ and on MAIN's web/, then compared.

    uv run --no-project --with playwright==1.65.2 python tools/ci_memory.py measure HEAD_DIR TREE_DIR OUT.json [--runs N] [--shard i/n]
    python3 tools/ci_memory.py compare head-*.json main-*.json

measure: HEAD_DIR's checks and perf_heap.py against TREE_DIR's web/ (served on a local port); --runs overrides each check's
--runs (medians); --shard i/n runs the checks whose index % n == i; a fixed `--churn N` in a check is left out (the
comparison with main replaces it). Head and main run as parallel jobs on identical runners: both on one 4-vCPU runner
at once timed out a ride, and one after the other takes ~20 min.
compare: HEAD fails a check when its own perf_heap.py run failed (the absolute budgets the script holds: memory B <= 300
MB and GPU <= 100 MB once the B gate is on main, the sampled 250 MB before that), or when its churn (c), where the script
prints one, is over main's by more than CHURN_NOISE. Prints a table, also to $GITHUB_STEP_SUMMARY.
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

CHURN_NOISE = 1.10  # head's churn may be up to 10 % over main's (the spread of medians between runners)
PORT = 8790


def last(pat, text):
    m = re.findall(pat, text)
    return float(m[-1]) if m else None


def figures(out):
    """(memory B or the sampled peak, GPU, churn) from perf_heap's output: its MEDIAN line, else its last run's lines."""
    med = [x for x in out.splitlines() if x.startswith("MEDIAN")]
    if med:
        return last(r"memory B ([\d.]+)", med[-1]), last(r"GPU ([\d.]+) MB", med[-1]), last(r"churn \(c\) ([\d.]+)", med[-1])
    return (last(r"MEMORY \(B\) ([\d.]+)", out) or last(r"PEAK heap \(total, sampled\) ([\d.]+)", out),
            last(r"GPU buffers \+ textures ([\d.]+)", out), last(r"churn \(c\) ([\d.]+)", out))


def measure(head, tree, out_path, runs=None, shard="0/1"):
    sys.path.insert(0, str(head / "tools"))
    from regress.runner import checks
    i, n = map(int, shard.split("/"))
    todo = [c for k, c in enumerate(x for x in checks() if x.get("cmd") and "perf_heap" in x["cmd"][0]) if k % n == i]
    res = {}
    if todo:
        srv = subprocess.Popen([sys.executable, "-m", "pipeline", "serve", str(PORT)], cwd=tree, stdout=subprocess.DEVNULL)
        for _ in range(120):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{PORT}/index.html", timeout=5)
                break
            except OSError:
                time.sleep(1)
        try:
            for c in todo:
                args = list(c["cmd"][1:])
                if "--churn" in args:
                    k = args.index("--churn")
                    del args[k:k + 2]
                if runs:
                    if "--runs" in args:
                        args[args.index("--runs") + 1] = runs
                    else:
                        args += ["--runs", runs]
                t = time.time()
                p = subprocess.run([sys.executable, str(head / c["cmd"][0]), f"http://127.0.0.1:{PORT}/", *args], cwd=head,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=3600)
                print(f"--- {c['name']}\n{p.stdout}", flush=True)
                res[c["name"]] = {"rc": p.returncode, "fig": figures(p.stdout), "s": round(time.time() - t)}
        finally:
            srv.terminate()
    else:
        print(f"no memory check in shard {shard}")
    Path(out_path).write_text(json.dumps(res))
    return 0


def compare(files):
    """head-*.json and main-*.json (by file name), matched by check name."""
    head, main = {}, {}
    for f in files:
        (head if Path(f).name.startswith("head") else main).update(json.loads(Path(f).read_text()))
    rows, fail = [], False
    for name, h in head.items():
        m = main.get(name, {"rc": None, "fig": [None] * 3, "s": None})
        why = []
        if h["rc"]:
            why.append(f"perf_heap exit {h['rc']}")
        hc, mc = h["fig"][2], m["fig"][2]
        if hc is not None and mc is not None and hc > mc * CHURN_NOISE:
            why.append(f"churn {hc:.0f} > main {mc:.0f} x {CHURN_NOISE}")
        fail |= bool(why)
        rows.append(f"| {name} | {h['fig'][0]} / {m['fig'][0]} | {h['fig'][1]} / {m['fig'][1]} | {hc} / {mc} | {h['s']} / {m['s']} s | {'; '.join(why) or 'ok'} |")
    table = "\n".join(["| check | memory MB head / main | GPU MB | churn (c) MB | time | result |", "|---|---|---|---|---|---|", *rows])
    print(table)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write("### Memory gate (head vs main)\n\n" + table + "\n")
    return 1 if fail or not head else 0


def main(argv):
    opt = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d  # noqa: E731
    if argv and argv[0] == "measure":
        return measure(Path(argv[1]).resolve(), Path(argv[2]).resolve(), argv[3], opt("--runs"), opt("--shard", "0/1"))
    if argv and argv[0] == "compare":
        return compare(argv[1:])
    sys.exit(__doc__)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
