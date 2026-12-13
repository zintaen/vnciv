"""Refresh tools/regress/timings.json, each regress check's time on CI's runners (the shards' balance: runner.shard()),
from the logs of finished Gates runs (gh CLI, signed in):

    python3 tools/regress/timings.py RUN_ID [RUN_ID ...]

Each check's median over the runs' first tries (a retried check counts its two tries), whole seconds. Checks not seen
in these runs keep their old time; a check gone from the suite drops out.
"""
import json
import re
import statistics
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from regress.runner import TIMES, checks  # noqa: E402

LINE = re.compile(r"Z (?:PASS|FAIL) (.*) \(([\d.]+)s\)$", re.M)


def gh(*a):
    return subprocess.run(["gh", *a], capture_output=True, text=True, check=True).stdout


def main(runs):
    seen = {}
    for run in runs:
        for line in gh("run", "view", run, "--json", "jobs", "-q", '.jobs[]|select((.name|startswith("regress ")) and .conclusion != "skipped")|.databaseId').split():
            per = {}
            for name, s in LINE.findall(gh("run", "view", "--job", line, "--log")):
                per[name] = per.get(name, 0) + float(s)
            for name, s in per.items():
                seen.setdefault(name, []).append(s)
    old = json.loads(TIMES.read_text()) if TIMES.exists() else {}
    names = {c["name"] for c in checks()}
    new = {n: round(statistics.median(seen[n])) if n in seen else old[n] for n in sorted(names) if n in seen or n in old}
    TIMES.write_text(json.dumps(new, ensure_ascii=False, indent=0) + "\n")
    print(f"{len(new)} checks timed ({len(seen)} seen in {len(runs)} runs), {sum(new.values()) / 60:.0f} min in all")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]) if sys.argv[1:] else __doc__)
