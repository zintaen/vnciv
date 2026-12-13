"""CI: classify a pull request's changed files by scope (`none` | `2d` | `3d` | `all`), or print `true`/`false` for
whether heavy gates (regress, memory, validate_world) are needed. Reads `git diff --name-only` on stdin.

    git diff --name-only BASE HEAD | python3 tools/ci_changes.py           # true | false (backwards-compatible)
    git diff --name-only BASE HEAD | python3 tools/ci_changes.py --scope   # none | 2d | 3d | all
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from regress.runner import CHECK_SCOPE  # noqa: E402

SAFE = re.compile(r"^(docs/[^\n]*|[^/\n]+\.md)$")
SHARED_GAME = frozenset({
    "assets.js", "chars.js", "country.js", "countrylife.js",
    "journal.js", "net.js", "vehicles_v.js",
})
ONLY_3D_RE = re.compile(
    r"^("
    r"web/js/i18n/(?:vi|en)-(?:game(?!atlas)[^\n/]*|fun|look[^\n/]*|chat|sound|culture|osmfull)\.js"
    r"|tests/test_game[^\n/]*\.py"
    r"|tools/validate_world\.mjs"
    r"|tools/perf_heap\.py"
    r")$"
)
ONLY_2D_RE = re.compile(
    r"^("
    r"web/js/render/[^\n]+"
    r"|web/js/ext/(?:advisors|analysis|atmos|basemap|cityView|communes|daynight|environment|explore|flora|flows"
    r"|geo|guide|h3|hexlife|home|intro|islands2d|land|layers|livelihood|living|motion|nature|notebook|now|npc"
    r"|people|poi|regions|sacred|sky|society|story|street|tableview|timeseek|tour|traffic|video|water2d"
    r"|wildlife|zoombar)/[^\n]+"
    r"|web/dev/(?:probe2d|sweep)\.js"
    r"|tools/sweep2d\.py"
    r"|web/assets/(?:map|sprites)/[^\n]+"
    r")$"
)


def _kind(path):
    """Classify one non-SAFE path as '2d', '3d', or 'all'."""
    if path.startswith("web/js/ext/game/"):
        rel = path[len("web/js/ext/game/"):]
        if rel.startswith("detail/") or rel in SHARED_GAME:
            return "all"
        return "3d"
    if path.startswith("tools/regress/checks/"):
        name = path[len("tools/regress/checks/"):]
        if "/" not in name:
            cs = CHECK_SCOPE.get(name, "both")
            return cs if cs in ("2d", "3d") else "all"
        return "all"
    if ONLY_3D_RE.match(path):
        return "3d"
    if ONLY_2D_RE.match(path):
        return "2d"
    return "all"


def scope(paths):
    """Return 'none' (docs-only), '2d', '3d', or 'all' for a list of changed repo-relative paths."""
    paths = [p.strip() for p in paths if p.strip()]
    if not paths:
        return "all"
    nonsafe = [p for p in paths if not SAFE.match(p)]
    if not nonsafe:
        return "none"
    kinds = {_kind(p) for p in nonsafe}
    if kinds == {"3d"}:
        return "3d"
    if kinds == {"2d"}:
        return "2d"
    return "all"


def heavy(paths):
    return scope(paths) != "none"


if __name__ == "__main__":
    lines = sys.stdin.read().splitlines()
    if "--scope" in sys.argv[1:]:
        print(scope(lines))
    else:
        print("true" if heavy(lines) else "false")
