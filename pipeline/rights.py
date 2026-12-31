"""Who may do what here (docs/agents/RULES.md, "Who may do what"): the owner everything; a member, whom the owner gave write access on GitHub,
everything but the working rules; anybody else BUILD, handed in by pull request.
`python -m pipeline.rights --ci BASE HEAD LOGIN ASSOCIATION` is the lock, on GitHub, with main's own code (.github/workflows/street.yml). What
`start` offers on somebody's computer only follows it."""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = "zintaen/vnciv"
SAY = {"claude.md", "claude.local.md", "agents.md", "agents.override.md", "gemini.md", ".cursorrules", ".windsurfrules", ".aider.conf.yml", "copilot-instructions.md", ".mcp.json",
       ".claude", ".codex", ".agents", ".cursor", ".gemini", ".windsurf"}  # files and folders that agents obey, wherever they lie
# What is taken from outside, file by file: the data of one area, or one new model recipe in a folder of its own (a file beside others could take the
# place of a module they load). The owner's lists, the files the game reads and existing recipes are not among them.
AREA = r"web/data/game/measured/([a-z]{2,5}-[0-9]{2,3}-[0-9]{2,3})/(?:[a-z0-9][a-z0-9-]{0,60}\.json|proof/[a-z0-9][a-z0-9-]{0,60}-plan\.svg)"
RECIPE = r"tools/blender/recipes/([a-z][a-z0-9_]{2,63})/(?:recipe\.py|figures\.json)"
MAY = re.compile(f"{AREA}|{RECIPE}")
MOST = 200  # files in one pull request from outside
LOOKED_AT = "# Working rules"  # CODEOWNERS: what stands above this line is only looked at before it goes in


def rules():
    """[(path, its owners)] of CODEOWNERS; the last one that fits counts, as on GitHub"""
    L = [l.split("#")[0].split() for l in (ROOT / ".github/CODEOWNERS").read_text().split(LOOKED_AT, 1)[1].splitlines()]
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
            for f in files if kept(f) or not member and not MAY.fullmatch(f)]


def clean(s):
    """A sentence with words from outside, for GitHub's log: one line, no hidden character, and no command to the runner in it."""
    return re.sub(r"[^\x20-\x7e\u00a0-\u00ac\u00ae-\u1eff]|[\u061c\u180e]", "?", s).replace("##[", "#?[").replace("::", ":?:")


def changes(base, head, cwd=ROOT):
    """[(mode, status, path)] of a pull request: what it changes since it left main; a file that moved is one gone and one new."""
    r = subprocess.run(["git", "diff", "--raw", "--no-renames", "--no-ext-diff", "--no-textconv", "-z", f"{base}...{head}"], cwd=cwd, capture_output=True, check=True).stdout.split(b"\0")
    return [(a.split()[1].decode(), a.split()[4].decode()[:1], f.decode(errors="replace")) for a, f in zip(r[::2], r[1::2])]


def shapes(C, login, association, there=lambda folder: False):
    """What besides the names is not taken from outside. there(folder): is it on main already?"""
    if login.lower() in owners() or association in ("OWNER", "MEMBER", "COLLABORATOR"):
        return []
    E = [f"{f}: only plain files, no links, programs or other repositories" for m, s, f in C if s != "D" and m != "100644"]
    E += [f"{f}: nothing that is on main is taken away from outside" for m, s, f in C if s == "D"]
    A, R = ({M[i] for _, _, f in C if (M := MAY.fullmatch(f)) and M[i]} for i in (1, 2))
    if len(A) + len(R) > 1:
        E.append(f"one area or one recipe in a pull request, not {sorted(A | R)}")
    E += [f"tools/blender/recipes/{r}: is there already; from outside only new recipes are taken" for r in sorted(R) if there(f"tools/blender/recipes/{r}")]
    E += [f"tools/blender/recipes/{r}: without recipe.py" for r in sorted(R) if f"tools/blender/recipes/{r}/recipe.py" not in [f for _, _, f in C]]
    if len(C) > MOST:
        E.append(f"{len(C)} files, at most {MOST}")
    return E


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


def decides(who):
    """may this person answer a question that waits for a decision? (HQ on somebody else's computer: it is the owner's to decide, or a member's)"""
    return who != "outside"


def main(a):
    base, head, *who = a[1:]  # the author of the pull request and, if it is somebody else, who changed it last: login and association of each
    C = changes(base, head)
    there = lambda d: subprocess.run(["git", "cat-file", "-e", f"{base}:{d}"], cwd=ROOT, capture_output=True).returncode == 0
    W = list(zip(who[::2], who[1::2], strict=True))
    bad = sorted({b for w in W for b in (*refused([f for _, _, f in C], *w), *shapes(C, *w, there))}) if who else ["nobody named"]
    print("\n".join("  NO   " + clean(b) for b in bad[:50]) + (f"\n  and {len(bad) - 50} more" if len(bad) > 50 else "") or "every changed file is one this person may change")
    if any(f.startswith("tools/blender/recipes/") for _, _, f in C):
        print("  note a recipe is code: a main developer reads it whole before anybody runs it, in a sandbox; built anew, it is held against the old one: pipeline/model_compare.py, tools/model_pairs.py")
    return bool(bad)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
