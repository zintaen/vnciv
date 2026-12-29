"""Who may do what here (docs/agents/RULES.md, "Who may do what"): the owner everything; a member, whom the owner gave write access on GitHub,
everything but the working rules; anybody else BUILD, handed in by pull request.
`python -m pipeline.rights --ci BASE HEAD LOGIN ASSOCIATION` is the lock, on GitHub, with main's own code (.github/workflows/street.yml). What
`start` offers on somebody's computer only follows it."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = "zintaen/vnciv"
SAY = {"claude.md", "claude.local.md", "agents.md", "agents.override.md", "gemini.md", ".cursorrules", ".windsurfrules", ".mcp.json",
       ".claude", ".codex", ".agents", ".cursor", ".gemini", ".windsurf"}  # files and folders that agents obey, wherever they lie
BUILD_MAY = ("web/data/game/measured/", "tools/blender/", "data/entity-review.json", "pipeline/street/works.json")


def rules():
    """[(path, its owners)] of CODEOWNERS; the last one that fits counts, as on GitHub"""
    L = [l.split("#")[0].split() for l in (ROOT / ".github/CODEOWNERS").read_text().splitlines()]
    return [(l[0].lstrip("/"), l[1:]) for l in L if l]


def owners():
    return {o.lstrip("@").lower() for _, O in rules() for o in O}


def kept(path):
    """is this file a working rule, which only the owner changes?"""
    path = path.casefold()  # (a Mac takes docs/Agents for docs/agents)
    return bool(SAY & set(path.split("/"))) or bool(next((O for p, O in reversed(rules()) if path == p.casefold() or p.endswith("/") and path.startswith(p.casefold())), []))


def refused(files, login, association):
    if login.lower() in owners():
        return []
    member = association in ("OWNER", "MEMBER", "COLLABORATOR")
    return [f"{f}: " + ("a working rule; only the owner changes it" if kept(f) else "from outside the project only what BUILD makes is taken")
            for f in files if kept(f) or not member and not any(f == p or p.endswith("/") and f.startswith(p) for p in BUILD_MAY)]


def level():
    """owner, member or outside, as GitHub sees who is logged in here; None when it cannot be asked"""
    try:
        r = subprocess.run(["gh", "api", "graphql", "-f", "query={viewer{login} repository(owner:\"%s\",name:\"%s\"){viewerPermission}}" % tuple(REPO.split("/")),
                            "-q", '.data|.viewer.login+" "+.repository.viewerPermission'], capture_output=True, text=True, timeout=15)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if r.returncode or len(r.stdout.split()) != 2:
        return None
    login, may = r.stdout.split()
    return "owner" if login.lower() in owners() else "member" if may in ("ADMIN", "MAINTAIN", "WRITE") else "outside"


def main(a):
    base, head, *who = a[1:]  # the author of the pull request and, if it is somebody else, who changed it last: login and association of each
    r = subprocess.run(["git", "diff", "--name-only", "--no-renames", "-z", f"{base}...{head}"], cwd=ROOT, capture_output=True, text=True, check=True)
    files = [f for f in r.stdout.split("\0") if f]
    bad = sorted({b for w in zip(who[::2], who[1::2], strict=True) for b in refused(files, *w)}) if who else ["nobody named"]
    print("\n".join(bad) or "every changed file is one this person may change")
    return bool(bad)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
