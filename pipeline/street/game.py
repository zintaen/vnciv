"""street game AREA STREET | --approved: the measured data file -> the small files the game reads, web/data/game/measured/<area>--<street>.json
and .fronts.json (every photo listed once), and their line in index.json. Colours are balanced here (STREET_COLOURS.md). AREA STREET: to look at your own street in the game; do not commit
these files. It then says what of the file the game cannot draw yet (measured/form.test.mjs). --approved: every street the owner has approved, and no other (a maintainer, at a release)."""
import copy
import json
import math
import shutil
import subprocess

from ..geo import m_per_deg
from . import rules
from .check import CLUSTER, DATA, NOTES, ROOT, colours

FRONTS = ("photos", "fronts", "side_fronts")
PROOF = ("complete", "rules", "stretches", "inferred", "auto", "relief", "night", "gaps_trees", "colours", "looked", "gone")  # (what check reads and the game does not)
SURE = {"src": "measured", "light_src": "inferred", "cls": "fixed"}  # (goes without saying)


def small(D):
    """-> (ground and things as they are, fronts with every photo listed once)"""
    D = {k: copy.deepcopy(v) for k, v in D.items() if k not in PROOF}
    P = {}

    def walk(o):
        if isinstance(o, list):
            for v in o:
                walk(v)
        elif isinstance(o, dict):
            for k, v in SURE.items():
                if o.get(k) == v:
                    del o[k]
            if o.get("seen") == "photo" and isinstance(o.get("photo"), str):
                del o["seen"]
                o["photo"] = P.setdefault((o["photo"], o.pop("date", None)), len(P))
            for v in o.values():
                walk(v)

    for k in ("fronts", "side_fronts"):
        walk(D.get(k, []))
    F = {k: D.pop(k) for k in FRONTS[1:] if k in D}
    return D, {"photos": [list(p) for p in P], **F}


def place(axis):
    """-> [lon, lat of the middle, m from there to the farther end]"""
    lon, lat = ((axis[0][i] + axis[-1][i]) / 2 for i in (0, 1))
    kx, ky = m_per_deg(lat)
    return [round(lon, 7), round(lat, 7), round(max(math.hypot((x - lon) * kx, (y - lat) * ky) for x, y in axis), 1)]


def write(cid, s, text):
    g, n = ROOT / DATA, f"{cid}--{s}"
    for name, o in zip((f"{n}.json", f"{n}.fronts.json"), small((colours.balanced if colours else copy.deepcopy)(json.loads(text)))):
        (g / name).write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")) + "\n")
    f = g / "index.json"
    I = json.loads(f.read_text()) if f.exists() else {}
    I.setdefault("streets", {})[n] = place(json.loads(text)["axis"])
    f.write_text(json.dumps(I, ensure_ascii=False) + "\n")
    return sum((g / x).stat().st_size for x in (f"{n}.json", f"{n}.fronts.json"))


def main(a):
    d = ROOT / DATA
    if a == ["--approved"]:
        from .state import one
        f = d / "approved.json"
        ok = {x["sha"] for x in json.loads(f.read_text())} if f.exists() else set()
        J = [(p.parent.name, p) for p in sorted(d.glob("*-*-*/*.json")) if p.name not in NOTES and one(p.read_text(), ok, rules.version())[0]["state"] == "approved"]
    elif len(a) == 2 and CLUSTER.fullmatch(a[0]) and (d / a[0] / f"{a[1]}.json").exists():
        J = [(a[0], d / a[0] / f"{a[1]}.json")]
    else:
        print(__doc__)
        return 2
    for cid, p in J:
        print(f"{cid} {p.stem}: {write(cid, p.stem, p.read_text()) / 1000:.0f} kB")
    print(f"{len(J)} streets for the game" + ("" if a == ["--approved"] else "; for your own look, not for the pull request"), flush=True)
    if a != ["--approved"]:  # does all of it get drawn? What has no drawing is named, by kind and number
        if not shutil.which("node"):
            print("(node is not on this computer: the drawing code's own test is left out here, GitHub runs it)")
            return 0
        return subprocess.run(["node", str(ROOT / "web/js/ext/game/measured/form.test.mjs")]).returncode
    return 0
