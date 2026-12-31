"""The rules every machine works by: docs/STREET_RULES.md, kinds.json and limits.json, one version for the three."""
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FILES = ("docs/STREET_RULES.md", "pipeline/street/kinds.json", "pipeline/street/limits.json")
KINDS = json.loads((ROOT / FILES[1]).read_text(encoding="utf-8"))
LIMITS = json.loads((ROOT / FILES[2]).read_text(encoding="utf-8"))


def measurable(s):
    """Can this stretch of clusters.json be measured? Only with 360-degree photos along enough of it: ordinary photos alone gave 0 of 22 house joints and 0 of 9 trees."""
    return s["round"] >= LIMITS["round_share"] * s["m"]


def _git(*a, cwd=ROOT):
    r = subprocess.run(["git", *a], cwd=cwd, capture_output=True, timeout=60)
    return r.stdout if r.returncode == 0 else None


def _hash(texts):
    return hashlib.sha256(b"\0".join(t.replace(b"\r\n", b"\n") for t in texts)).hexdigest()[:12]


def version(ref=None, cwd=ROOT):
    """Of the files here, or of those at a commit (None if they are not all there)."""
    T = [(Path(cwd) / f).read_bytes() if ref is None else _git("show", f"{ref}:{f}", cwd=cwd) for f in FILES]
    return None if None in T else _hash(T)


NO_NEW_DEMAND = {"a5ff21667cc7": ("d3e11f4f5d2c",)}  # {the version here: older ones a street may still have been checked by, as the change asked nothing new of it}; void by itself after the next change


def stands(v, here=None):
    """Is a file checked by version v still good?"""
    here = here or version()
    return v == here or v in NO_NEW_DEMAND.get(here, ())


def history(ref, cwd=ROOT):
    """[(commit, version)] of the rules, newest first."""
    return [(c, version(c, cwd)) for c in (_git("log", "--format=%H", ref, "--", *FILES, cwd=cwd) or b"").decode().split()]


def newest(cwd=ROOT):
    """Fetches main; None if the rules here are the newest (or a change of them, not yet on main), else why not."""
    if _git("fetch", "-q", "--no-tags", "origin", "main", cwd=cwd) is None:
        return "the newest rules could not be fetched from origin/main: check the network and run it again"
    here, there = version(cwd=cwd), version("FETCH_HEAD", cwd)
    if there and here != there and here in [v for _, v in history("FETCH_HEAD", cwd)[1:]]:
        return f"the rules here ({here}) are older than those on main ({there}): git merge origin/main, then run it again"
    return None


def changed(old, ref="HEAD", cwd=ROOT):
    """What changed since version `old`, in words."""
    c = old and next((c for c, v in history(ref, cwd) if v == old), None)
    if not c:
        return ["that version is not in the history of main"]
    out = []
    for f in FILES[1:]:
        was, now = json.loads(_git("show", f"{c}:{f}", cwd=cwd)), json.loads((Path(cwd) / f).read_text(encoding="utf-8"))
        out += [f"{'new' if k not in was else 'gone' if k not in now else 'changed'}: {k}" for k in sorted(set(was) | set(now)) if was.get(k) != now.get(k)]
    d = (_git("diff", "-U0", c, ref, "--", FILES[0], cwd=cwd) or b"").decode()
    head = {l.split("@@")[-1].strip() for l in d.splitlines() if l.startswith("@@")} - {""}
    return out + [f"text under: {h}" for h in sorted(head)] or ["wording only"]
