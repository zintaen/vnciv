"""Regenerate CHANGELOG.md from git history: one line per commit (no merges), newest first, grouped by date.

  python3 tools/changelog.py     # rewrite CHANGELOG.md (run it after merging; it lists commits up to HEAD)
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "CHANGELOG.md"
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


def main() -> int:
    log = subprocess.run(["git", "log", "--no-merges", "--date=short", "--format=%ad%x09%h%x09%s"],
                         cwd=ROOT, check=True, capture_output=True, text=True).stdout
    OUT.write_text(render(log))
    return 0


if __name__ == "__main__":
    assert render("2026-01-02\tabc\tb\n2026-01-01\tdef\ta\n").count("## ") == 2
    assert short("Anh's notes (Anh)") == "owner's notes (owner)"
    assert short("x " * 200).endswith(" …") and len(short("x " * 200)) <= MAX + 2
    sys.exit(main())
