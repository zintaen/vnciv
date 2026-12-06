"""CI: do a pull request's changed files need the heavy gates (regress, memory, validate_world)? Reads `git diff
--name-only` on stdin, prints true or false. A whitelist: only paths that no heavy gate reads are safe (the docs and
the top-level Markdown files); any other path, a rename's other side or an empty list (unsure) means true.

    git diff --name-only BASE HEAD | python3 tools/ci_changes.py
"""
import re
import sys

SAFE = re.compile(r"^(docs/[^\n]*|[^/\n]+\.md)$")


def heavy(paths):
    paths = [p for p in paths if p.strip()]
    return not paths or not all(SAFE.match(p) for p in paths)


if __name__ == "__main__":
    print("true" if heavy(sys.stdin.read().splitlines()) else "false")
