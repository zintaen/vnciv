"""CI's memory gate: the phone memory checks of the regress suite (its `cmd` checks: tools/perf_heap.py with each path's
arguments), run with HEAD's perf_heap.py against HEAD's web/ and against MAIN's web/ at the same time, on the same
runner, so the runner's noise hits both alike.

    uv run --no-project --with playwright==1.65.2 python tools/ci_memory.py HEAD_DIR MAIN_DIR [--runs N] [--shard i/n]

HEAD fails when its own perf_heap.py run fails (the absolute budgets that script holds: memory B <= 300 MB and GPU <= 100
MB once the B gate is on main, the sampled 250 MB before that), or when its churn (c), where the script prints one, is
over main's by more than CHURN_NOISE. A fixed `--churn N` ratchet in a check is replaced by that comparison with main.
--runs overrides each check's --runs (medians). --shard i/n runs the checks whose index % n == i (CI's parallel jobs). Prints a table, also to $GITHUB_STEP_SUMMARY.
"""
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

CHURN_NOISE = 1.10  # head's median churn may be up to 10 % over main's (the spread of medians on one runner)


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


def main(argv):
    head, main_ = Path(argv[0]).resolve(), Path(argv[1]).resolve()
    runs = argv[argv.index("--runs") + 1] if "--runs" in argv else None
    sys.path.insert(0, str(head / "tools"))
    from regress.runner import checks
    i, n = map(int, (argv[argv.index("--shard") + 1] if "--shard" in argv else "0/1").split("/"))
    todo = [c for k, c in enumerate(x for x in checks() if x.get("cmd")) if k % n == i]
    if not todo:
        print(f"no memory check in shard {i}/{n}")
        return 0
    srv = [subprocess.Popen([sys.executable, "-m", "pipeline", "serve", str(port)], cwd=t, stdout=subprocess.DEVNULL)
           for port, t in ((8790, head), (8791, main_))]
    for port in (8790, 8791):
        for _ in range(120):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/index.html", timeout=5)
                break
            except OSError:
                time.sleep(1)
    rows, fail = [], False
    try:
        for c in todo:
            args = list(c["cmd"][1:])
            if "--churn" in args:
                i = args.index("--churn")
                del args[i:i + 2]
            if runs:
                if "--runs" in args:
                    args[args.index("--runs") + 1] = runs
                else:
                    args += ["--runs", runs]
            t = time.time()
            ps = [subprocess.Popen([sys.executable, str(head / c["cmd"][0]), f"http://127.0.0.1:{port}/", *args], cwd=head,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for port in (8790, 8791)]
            outs = [p.communicate(timeout=3600)[0] for p in ps]
            for name, out in zip(("head", "main"), outs):
                print(f"--- {c['name']} [{name}]\n{out}", flush=True)
            h, m = figures(outs[0]), figures(outs[1])
            why = []
            if ps[0].returncode:
                why.append(f"perf_heap exit {ps[0].returncode}")
            if h[2] is not None and m[2] is not None and h[2] > m[2] * CHURN_NOISE:
                why.append(f"churn {h[2]:.0f} > main {m[2]:.0f} x {CHURN_NOISE}")
            fail |= bool(why)
            rows.append(f"| {c['name']} | {h[0]} / {m[0]} | {h[1]} / {m[1]} | {h[2]} / {m[2]} | {time.time() - t:.0f} s | {'; '.join(why) or 'ok'} |")
    finally:
        for p in srv:
            p.terminate()
    table = "\n".join(["| check | memory MB head / main | GPU MB | churn (c) MB | time | result |", "|---|---|---|---|---|---|", *rows])
    print(table)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write("### Memory gate (head vs main, same runner)\n\n" + table + "\n")
    return 1 if fail else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
