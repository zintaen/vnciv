"""One model as another commit has it: the way over to a model built anew, and the way back.

    python3 -m pipeline.model_switch KEY COMMIT [FOLDER]

KEY: veh=... or char=... (pipeline/model_standard.py). COMMIT: for the new one the branch it was built on, for the old one any commit that still had it, such as a
release's tag. Only this model's rows and files change, nothing is committed. Its files come out of git or, by their hash, from the asset server, which keeps those of
the two newest releases (tools/store.py cdn-gc); FOLDER: a checkout that holds the new files while they are not uploaded yet (upload them before the change goes to main: tools/store.py web-push).
All files are fetched and checked before the first one is written. The models of a shared pack (kit) are exchanged on their own page in the asset manager."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tools")]
import store  # noqa: E402

GAME = "web/assets/game/"
# kind: (its folders, its list, [(table, name of the row)], what its files' names begin with)
KINDS = {"veh": ((GAME + "vehicles/", GAME + "parked/"), GAME + "vehicles/manifest.json", [("vehicles", "{}")], ("veh-", "")),
         "char": ((GAME + "chars/",), GAME + "chars/chars.json", [("characters", "{}"), ("files", "people-{}")], ("people-",))}


def owner(f, dirs, fronts, ids):
    """Whose file is it? The longest name that fits: car_mazda_3_sport.glb is not car_mazda_3's. (The list may be an outsider's: a path that leaves the folder is nobody's.)"""
    if not f.startswith(dirs) or f.endswith(".json") or ".." in f or "\\" in f:
        return None
    n = f.rsplit("/", 1)[1]
    for p in fronts:
        if n.startswith(p) and (fit := [i for i in ids if n[len(p):].startswith(i) and n[len(p) + len(i):][:1] in ("-", "_", ".")]):
            return max(fit, key=len)
    return None


def switch(key, commit, folder=None, root=ROOT, get=store.fetch):
    """-> [paths changed]; raises SystemExit with a sentence, before anything is written"""
    kind, _, name = key.partition("=")
    if kind not in KINDS:
        raise SystemExit(f"{key}: only veh=... and char=... have files of their own; a kit model is exchanged on its page in the asset manager")
    git = lambda *a: subprocess.run(["git", *a], cwd=root, capture_output=True)  # noqa: E731
    r = git("rev-parse", "--verify", "--quiet", "--end-of-options", commit + "^{commit}")
    if r.returncode:
        raise SystemExit(f"{commit}: no such commit here")
    sha = r.stdout.decode().strip()
    show = lambda f: git("show", f"{sha}:{f}").stdout  # noqa: E731
    dirs, lst, tables, fronts = KINDS[kind]
    now, then = json.loads((root / lst).read_text(encoding="utf-8")), json.loads(show(lst))
    web, web_then = store.load_web(root), json.loads(show(store.WEB_MANIFEST))
    if name not in then[tables[0][0]]:
        raise SystemExit(f"{key}: {commit} has no such model")
    ids = set(now[tables[0][0]]) | set(then[tables[0][0]])
    mine = lambda fs: {f for f in fs if owner(f, dirs, fronts, ids) == name}  # noqa: E731
    small = lambda *a: mine(git(*a, "-z", "--name-only", *(["-r", sha] if a[0] == "ls-tree" else []), "--", *dirs).stdout.decode().split("\0"))  # noqa: E731
    in_git, listed = small("ls-tree"), mine(web_then["files"])
    new = {f: show(f) for f in in_git - listed}
    for f in listed:
        e = web_then["files"][f]
        good = lambda b: b is not None and hashlib.sha256(b).hexdigest() == e["sha256"]  # noqa: E731,B023
        near = (p.read_bytes() for p in (root / f, *([Path(folder) / f] if folder else [])) if p.is_file())
        new[f] = next((b for b in near if good(b)), None) or get(web["cdn"] + e["name"])  # (this checkout's server, never one the other commit names)
        if not good(new[f]):
            raise SystemExit(f"{f}: the asset server does not have it as {commit} names it; if it was built here, give the folder that holds it")
    gone = mine([f for f in git("ls-files", "-z", "--", *dirs).stdout.decode().split("\0")] + list(web["files"])) - set(new)
    for f, b in new.items():
        store_write(root / f, b)
    if in_git - listed:  # (a kind of file that is ignored here but in git there would be missing in the commit)
        subprocess.run(["git", "add", "-f", "--", *sorted(in_git - listed)], cwd=root, check=True)
    for f in gone:
        (root / f).unlink(missing_ok=True)
    web["files"] = dict(sorted({**{f: e for f, e in web["files"].items() if f not in gone | set(new)}, **{f: web_then["files"][f] for f in listed}}.items()))
    for t, row in tables:
        if (k := row.format(name)) in then[t]:
            now[t][k] = then[t][k]
        else:
            now[t].pop(k, None)
    end = "\n" * (root / lst).read_text(encoding="utf-8").endswith("\n")
    (root / lst).write_text(json.dumps(now, ensure_ascii=False, indent=1) + end, encoding="utf-8")
    (root / store.WEB_MANIFEST).write_text(json.dumps(web, indent=1) + "\n")
    return sorted([*new, *gone, lst, store.WEB_MANIFEST])


def store_write(p, b):
    if not p.is_file() or p.read_bytes() != b:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b)


def main(a):
    if len(a) not in (2, 3):
        print(__doc__)
        return 2
    print("\n".join(switch(*a)))
    print(f"{a[0]} is as {a[1]} has it. Next: python3 tools/regen.py, the browser checks 260 and 303, then one commit for this model alone, so that `git revert` works as well.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
