"""Regenerate CHANGELOG.md from git history: one line per commit (no merges), newest first, grouped by date; and
docs/ROADMAP.md's "Stream merges" table (between its markers): each wt/<stream>'s last merge, so a stream never edits
the roadmap to say it was merged.

  python3 tools/changelog.py     # rewrite both from the history up to HEAD (not in CI, whose checkout is shallow)

Pull requests never run it or commit its outputs: every PR rewriting both files from its own history made them
conflict in almost every PR. The owner (or a session the owner asks) refreshes them now and then from a fresh
origin/main, in a PR that touches only these two files (docs/CONTRIBUTING.md "Generated files").
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "CHANGELOG.md"
ROADMAP = ROOT / "docs/ROADMAP.md"
MERGES = re.compile(r"(<!-- merges: tools/changelog.py -->\n).*?(<!-- /merges -->)", re.S)
REPO = "https://github.com/zintaen/vnciv/commit/"
MAX = 160  # subjects are long; the full text is one click away


def short(s: str) -> str:
    s = re.sub(r"\bAnh\b", "owner", s)  # no personal names in the published file
    return s if len(s) <= MAX else s[:MAX].rsplit(" ", 1)[0].rstrip(",;:") + " …"


def render(log: str) -> str:
    lines = ["# Changelog", "",
             "Generated from git history by `python3 tools/changelog.py`; do not edit by hand. "
             "One line per commit, newest first; long subjects are cut, the link has the full message.", ""]
    day = None
    for row in log.splitlines():
        d, h, s = row.split("\t", 2)
        if d != day:
            lines += ["", f"## {d}", ""] if day else [f"## {d}", ""]
            day = d
        lines.append(f"- {short(s)} ([{h}]({REPO}{h}))")
    return "\n".join(lines) + "\n"


def merges(log: str) -> str:
    """The newest merge of each wt/<stream> (log rows: date, sha, subject; newest first)."""
    last = {}
    for row in log.splitlines():
        d, h, s = row.split("\t", 2)
        m = re.match(r"Merge (?:pull request #\d+ from [\w.-]+/|branch )?'?(wt/[\w.-]+)", s)  # (a PR merge names user/wt/x)
        if m and m.group(1) not in last:
            last[m.group(1)] = (d, h)
    return "| Stream | Last merged | Commit |\n|---|---|---|\n" + "".join(f"| `{b}` | {d} | [{h}]({REPO}{h}) |\n" for b, (d, h) in sorted(last.items()))


def main() -> int:
    log = subprocess.run(["git", "log", "--no-merges", "--date=short", "--format=%ad%x09%h%x09%s"],
                         cwd=ROOT, check=True, capture_output=True, text=True).stdout
    OUT.write_text(render(log))
    log = subprocess.run(["git", "log", "--merges", "--date=short", "--format=%ad%x09%h%x09%s"],
                         cwd=ROOT, check=True, capture_output=True, text=True).stdout
    ROADMAP.write_text(MERGES.sub(lambda m: m.group(1) + merges(log) + m.group(2), ROADMAP.read_text()))
    return 0


if __name__ == "__main__":
    assert render("2026-01-02\tabc\tb\n2026-01-01\tdef\ta\n").count("## ") == 2
    assert short("Anh's notes (Anh)") == "owner's notes (owner)"
    assert short("x " * 200).endswith(" …") and len(short("x " * 200)) <= MAX + 2
    assert merges("2026-01-02\tb2\tMerge wt/a (x)\n2026-01-01\ta1\tMerge branch 'wt/a'\n").count("| `wt/a` | 2026-01-02 |") == 1
    assert "| `wt/b` | 2026-01-03 |" in merges("2026-01-03\tc3\tMerge pull request #7 from someone/wt/b\n2026-01-02\tc2\tMerge branch 'main' into wt/b\n")
    sys.exit(main())
