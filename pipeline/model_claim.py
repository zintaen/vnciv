"""Take one model for yourself, so that nobody else builds the same (docs/agents/BUILD.md, "Entities").

    python3 -m pipeline.model_claim NAME --vi "tên"          a new thing: NAME of small letters, figures and _
    python3 -m pipeline.model_claim KEY --better "what"      a model of the asset manager's list, built anew beside the old one
    ... --different      the names shown are other things        ... --person-agreed   the person has said yes to publishing

It opens a draft pull request `[model] NAME`; the lowest open number holds it, free again after DAYS without a push, as for streets (street/plan.py).
NAME is also the folder of the recipe: tools/blender/recipes/NAME/; one built anew lies in NAME__r2 and waits for a main developer's yes, the label rebuild-agreed. --holder "TITLE" (the check on GitHub): the number that holds what TITLE names, or nothing."""
import datetime as dt
import difflib
import json
import re
import sys
import unicodedata

from .street import plan
from .street.check import ROOT

DAYS = 7  # without a push
TITLE = r"\[model\] ([a-z](?:[a-z0-9]|_(?!_r[0-9])){2,63})(?:__r[0-9]{1,2})?(?: .*)?"  # (a rebuilt model, NAME__r2, is the same thing: one at a time)
FOLDER = "tools/blender/recipes/"
YES = "rebuild-agreed"  # the label of a main developer on the draft: people from outside cannot set labels


def folder(key):
    return re.sub(r"[^a-z0-9]+", "_", key.lower()).strip("_")


def plain(s):
    """Letters without their marks: "Cọc tiêu" -> "coc tieu" """
    return " ".join(re.findall(r"[a-z0-9]+", "".join(c for c in unicodedata.normalize("NFD", s.lower().replace("đ", "d")) if not unicodedata.combining(c))))


def near(name, vi, M):
    """[(key, name)] of what exists already under this name or one like it"""
    A = {k: (plain(k), plain(str(m["name"]))) for k, m in M.items()}
    mine = [w for w in (plain(name), plain(vi)) if w]
    like = lambda a, b: a == b or f" {a} " in f" {b} " or f" {b} " in f" {a} " or difflib.SequenceMatcher(None, a, b).ratio() > .85
    return [(k, M[k]["name"]) for k, W in A.items() if any(like(a, b) for a in mine for b in W if b)]


def agreed(name, labels):
    """What stands against this recipe folder: a model that exists is only built anew beside the old one, and after the yes."""
    from .model_standard import models
    old, r = re.fullmatch(r"(.+?)(?:__r([0-9]+))?", name).groups()
    known = old in map(folder, models()) or (ROOT / FOLDER / old).is_dir()
    if r is None:
        return [f"{name} exists: built anew it is {name}__r2, beside the old one, after a main developer's yes"] if known else []
    if not known:
        return [f"{old} is not in the game: a new thing has no __r{r}"]
    return [] if YES in labels else [f"{old} exists: a main developer says first whether it is to be built anew (label {YES})"]


def main(a):
    if a[:1] == ["--holder"]:
        S, M = re.fullmatch(plan.TITLE, a[1]), re.fullmatch(TITLE, a[1])
        if S or M:
            C = plan.open_claims(only=S[1]) if S else plan.open_claims(TITLE, DAYS, M[1])
            if C is None:
                print("GitHub does not answer: run this check again", file=sys.stderr)
                return 1
            print(next((str(n) for n, _, _ in C.values()), ""))
        return 0
    vi = a[a.index("--vi") + 1] if "--vi" in a[:-1] else ""
    want = a[0] if a and not a[0].startswith("--") else ""
    if not want:
        print(__doc__)
        return 2
    from .model_standard import models
    M, name = models(), folder(want)
    if not re.fullmatch(TITLE, f"[model] {name}"):
        print(f"{name}: 3 to 64 small letters, figures and _, a letter first")
        return 2
    key = next((k for k in M if k == want or folder(k) == name), None)
    better, old = a[a.index("--better") + 1] if "--better" in a[:-1] else "", bool(key) or (ROOT / FOLDER / name).exists()
    if old and not better:
        print(f'{key or name} is in the game already. What would you make better than it is? --better "..."')
        return 1
    if not old:
        if not vi:
            print(f'{want} is in no list. Is it a new thing? Then give its Vietnamese name too: --vi "..."')
            return 2
        L = near(name, vi, M)
        if L and "--different" not in a:
            print("There is something of this name already:\n" + "\n".join(f"  {k}: {n}" for k, n in L[:12]) + "\nIs it one of these? Ask the person. If it is another thing, run it again with --different.")
            return 3
    C = plan.open_claims(TITLE, DAYS, name)
    if C is None:
        print("Sign in first: the person runs `gh auth login` in a terminal of their own.")
        return 2
    if name in C and not C[name][2]:
        print(f"{name} is held by #{C[name][0]}: choose another")
        return 1
    if "--person-agreed" not in a:
        print(f"This publishes under the person's GitHub name: a branch model/{name} on their fork or this repository and a draft pull request '[model] {name}'."
              "\nThe commits carry the name and e-mail that git has for them, and their sign-off (docs/CONTRIBUTING.md, Your sign-off). Ask the person now. Only when they say yes, run it again with --person-agreed.")
        return 3
    if plan.git_dirty():
        print("The working copy has changes: commit or put them away first.")
        return 2
    was = name
    if old:
        name = next(n for i in range(2, 100) if not (ROOT / FOLDER / (n := f"{was}__r{i}")).exists())
    d, b = ROOT / FOLDER / name, f"model/{name}"
    plan.run("git", "fetch", "-q", plan.main_remote(), "main")
    plan.run("git", "switch", "-c", b, "FETCH_HEAD")
    d.mkdir(parents=True)
    (d / "figures.json").write_text(json.dumps(dict(key=key or name, vi=vi or str(M[key]["name"]), since=dt.date.today().isoformat(), **(dict(replaces=was, better=better, left_out={}) if old else {})), ensure_ascii=False) + "\n", encoding="utf-8")
    (d / "recipe.py").write_text(f'"""{name}: claimed, the recipe follows."""\n')
    plan.run("git", "add", str(d))
    plan.run("git", "commit", "-sqm", f"model: claim {name}")
    remote, head = plan.where(b)
    plan.run("git", "push", "-u", remote, b)
    plan.run("gh", "pr", "create", "--draft", "--base", "main", "--head", head, "--title", f"[model] {name}", "--body", f"Claim. The recipe follows on this branch. Lowest number holds the model; free again after {DAYS} days without a push.")
    n, mine = int(plan.gh("pr", "view", "--json", "number", "-q", ".number")), (plan.open_claims(TITLE, DAYS, was) or {}).get(was)
    if mine and mine[0] != n:
        print(f"#{mine[0]} was first. Close yours (ask the person): gh pr close {n}")
        return 1
    print(f"{name} is yours: #{n}. Push at least every {DAYS} days." + (f" Do not build yet: wait until a main developer has set the label {YES} on it." if old else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
