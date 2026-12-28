"""What fronts and boards are made of: read by eye, read again by somebody who does not see the first answers, then settled.
materials.py rows ROWS.json OUT.json       ROWS: [[side, metre, front | part | sign, {fields, "y": height}, day of the photo], ...]; finds the photo of
                                           that day with the best look at the spot. Words: limits.json (mat, age, make, stains). No day = concluded
materials.py ask OUT.json FOLDER           FOLDER = the sheets of recount.py FOLDER 5; writes questions.json there for the second reader
materials.py settle OUT.json ANSWERS.json DECISIONS.json
    says where the two differ in the main word (mat, or make and body). Each such row needs a decision after a third look, {"row": ...}:
    {"set": {field: word}, "why": ...}, {"keep": why}, {"other": true} (another surface was read: not tested) or {"doubt": why} (stays open).
    Without one it stops. A row nobody could settle keeps `doubt` and is shown as such.
materials.py put OUT.json street.json      writes the rows into fronts, parts and signs (`street measure` does it too when materials.json lies in the
                                           work folder). A row without a home is named; a sign without a row stays not assessed, and `check` says so"""
import json
import sys
from pathlib import Path

LIM = json.loads((Path(__file__).resolve().parents[1] / "limits.json").read_text())


def rows(src, out):
    import math

    import numpy as np
    sys.path.append(str(Path(__file__).resolve().parent))
    from auto_boards import wallline
    from flat import allcams, sees
    from geo import xy
    C, W, R = [c for c in allcams() if c.light > 25], {s: wallline(s) for s in ("left", "right")}, []
    for side, a, kind, q, day in json.load(open(src)):
        head = dict(side=side, a=a, kind=kind, **q)
        if not day:
            R.append(dict(head, seen="unknown" if all(v is None for v in q.values()) else "inferred"))
            continue
        aa, oo = W[side]
        k = np.isfinite(oo)
        o = float(np.interp(a, aa[k], oo[k])) - (1 if side == "left" else -1) * (q.get("out") or 0)
        X = np.r_[xy(a, o)[0], q.get("y", 4.)]
        best = max(((c.w / (2 * math.pi) if c.pano else c.p[0]) / float(np.linalg.norm(c.C - X)), str(c.name)) for c in C
                   if c.date == day and np.linalg.norm(c.C - X) < 45 and sees(c, X)) if any(c.date == day and np.linalg.norm(c.C - X) < 45 and sees(c, X) for c in C) else None
        if not best:
            sys.exit(f"no photo of {day} sees {side} {a} {kind}: another day, or leave the row out")
        R.append(dict(head, seen="photo", photo=Path(best[1]).stem, date=day))
    json.dump(R, open(out, "w"), ensure_ascii=False, indent=1)
    print(len(R), "rows")


def ask(R):
    """Every question names metre, height and day: without the height a reader answers for another storey."""
    Q = []
    for i, r in enumerate(R):
        if r.get("y") is None:
            raise SystemExit(f"row {i} has no height y")
        sign = r["kind"] == "sign"
        what = f"sign with the text or picture {r.get('text')!r}" if sign else f"part of the front: {r['t']}" if r["kind"] == "part" else "surface of the front at this height (not doors, windows, awnings or signs)" if r.get("storey") != 1 else "what closes this storey (door, shutter, glass front or its frame, wall)"
        Q.append(dict(q=i, side=r["side"], metre=r["a"], height_m=r["y"], day=r.get("date"), what=what, words={k: LIM[k] for k in (("make", "body") if sign else ("mat", "age", "stains"))},
                      fields=["make", "body", "letters_stand_out_4cm_or_more", "lit"] if sign else ["mat", "age", "stains"]))
    return Q


def settle(R, A, D):
    """-> rows with agree, second, settled, doubt, unsure; the rows that still need a decision"""
    if len(R) != len(A):
        raise SystemExit(f"{len(R)} rows, {len(A)} answers")
    out, todo = [], []
    for i, (r, a) in enumerate(zip(R, A)):
        r, d, key = dict(r), D.get(str(i), {}), ("make", "body") if r["kind"] == "sign" else ("mat",)
        off = [k for k in key if a.get(k) != r.get(k) and (k != "body" or a.get(k) and r.get(k))]
        more = [k for k in ("age", "lit", "stains") if a.get(k) is not None and r.get(k) is not None and (set(a[k]) != set(r[k]) if k == "stains" else a[k] != r[k])]
        if more:
            r["unsure"] = more
        if off:
            r["second"] = a.get(off[0])
        r["agree"] = None if d.get("other") else not off
        if off and not d:
            todo.append(f"{i} {r['side']} {r['a']} {r.get('text') or r.get('t') or r['kind']}: " + ", ".join(f"{k} {r.get(k)} or {a.get(k)}" for k in off))
        if d.get("set"):
            r.update(d["set"], settled="changed: " + d["why"])
        elif d.get("keep"):
            r["settled"] = "kept: " + d["keep"]
        elif d.get("doubt"):
            r.update(doubt=True, note="; ".join(filter(None, (r.get("note"), d["doubt"]))))
        out.append(r)
    return out, todo


SAY = ("mat", "age", "make", "body", "depth", "raise", "lit", "mount", "tile", "joints", "stains", "col", "reveal", "sill", "cornice", "slab", "flank", "seen", "photo", "date", "doubt", "unsure")


def plain(t):
    return "".join(c for c in str(t or "").lower() if c.isalnum())


def put(D, R):
    """-> rows that found no home (kept beside the front, in `also`). Doing it twice changes nothing."""
    lost = []
    signs = [(f["side"], (s["a0"] + s["a1"]) / 2, s[k]) for f in D["fronts"] for s in f.get("shops") or [] for k in ("sign", "blade") if isinstance(s.get(k), dict)]
    for r in R:
        say, home = {k: r[k] for k in SAY if r.get(k) is not None or k == "lit" and k in r}, None
        F = [f for f in D["fronts"] if f["side"] == r["side"] and f["a0"] - .3 <= r["a"] <= f["a1"] + .3]
        if r["kind"] == "sign":
            t = plain(r.get("text"))
            home = min(((abs(a - r["a"]), i) for i, (side, a, s) in enumerate(signs) if side == r["side"] and abs(a - r["a"]) < 6 and plain(s.get("text"))[:4] == t[:4]), default=None)
            home = home and signs[home[1]][2]
            say.pop("col", None)  # (the board's own colours were measured)
        elif F and r["kind"] == "front":
            home = F[0] if r.get("storey") in (None, 2) else F[0].setdefault("storey_mat", {}).setdefault(str(r["storey"]), {})
        elif F:
            P = F[0].setdefault("parts", [])
            home = min((p for p in P if p.get("t") == r["t"] and abs((p.get("a0", 0) + p.get("a1", 0)) / 2 - r["a"]) < 1.5), key=lambda p: abs((p["a0"] + p["a1"]) / 2 - r["a"]), default=None)
        if home is None:
            lost.append(r)
            more = F[0].setdefault("also", []) if F else []
            if not any((x["t"], x["a"]) == (r.get("t") or r["kind"], r["a"]) for x in more):
                more.append(dict(say, t=r.get("t") or r["kind"], a=r["a"], **{k: r[k] for k in ("text", "y", "note") if r.get(k) is not None}))
        else:
            if str(home.get("date") or "") > str(say.get("date") or ""):  # (a newer look at the thing keeps its day; the material was read on the older one)
                home["mat_seen"] = {k: say.pop(k) for k in ("photo", "date") if k in say}
            home.update(say)
    for f in D["fronts"]:  # a front read at one storey only: that is its surface as well, the upper ones first
        S = [f["storey_mat"][k] for k in sorted(f.get("storey_mat", {}), key=lambda k: (int(k) < 2, int(k)))]
        if S and not f.get("mat"):
            f.update({k: v for k, v in S[0].items() if k != "col" and not (k in ("photo", "date") and f.get("date"))})
        if S and f.get("reveal") is None:
            f.update({"reveal": r for r in [next((s["reveal"] for s in S if s.get("reveal") is not None), None)] if r is not None})
    return lost


if __name__ == "__main__":
    cmd, *a = sys.argv[1:] or [""]
    if cmd == "rows" and len(a) == 2:
        rows(*a)
    elif cmd == "ask" and len(a) == 2:
        Q = ask(json.load(open(a[0])))
        json.dump(Q, open(Path(a[1]) / "questions.json", "w"), ensure_ascii=False, indent=1)
        print(len(Q), "questions; give the folder to a reader who has not seen the rows; answers.json = [{q, fields...}] in the same order")
    elif cmd == "settle" and len(a) == 3:
        L, todo = settle(*(json.load(open(p)) if Path(p).exists() else {} for p in a))
        if todo:
            sys.exit("look a third time and decide:\n  " + "\n  ".join(todo))
        json.dump(L, open(a[0], "w"), ensure_ascii=False, indent=1)
        n = [r["agree"] for r in L]
        print(f"{n.count(True)} agree, {n.count(False)} differ, {n.count(None)} not tested, {sum(bool(r.get('doubt')) for r in L)} open")
    elif cmd == "put" and len(a) == 2:
        D, R = (json.load(open(p)) for p in a[::-1])
        for r in put(D, R):
            print("no home for", r["kind"], r["side"], r["a"], r.get("text") or r.get("t") or "")
        json.dump(D, open(a[1], "w"), ensure_ascii=False, indent=1)
    else:
        sys.exit(__doc__)
