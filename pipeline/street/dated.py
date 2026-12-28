"""The photo closest to today first (docs/STREET_RULES.md, "The newest source"): every single thing of a street with its day and the newest listed
photo that should show it. Standard library only; the step that looks at the photos is measure/newest.py, which writes `newest` into each thing."""
import hashlib
import json
import re

from .rules import KINDS, LIMITS

LIFE = ("parking", "traffic", "people", "numbers")  # counted over all days, or plain text on a front that has a day itself


def things(D):
    """-> {key: [(thing, the list it stands in or None)]}: top-level lists by their own name, boards and blades of the fronts under `boards`."""
    R = {}
    for k in KINDS:
        if k in LIFE:
            continue
        for p in KINDS[k]["in"]:
            if ":" not in p:
                R.setdefault(p, [(t, D[p]) for t in D.get(p) or [] if isinstance(t, dict)])
    B = R["boards"] = []
    on = {w for k in ("boards", "blades") for p in KINDS[k]["in"] if ":t=" in p for w in p.split("t=")[1].split("|")}
    for f in D["fronts"]:
        for s in f.get("shops") or []:
            B += [(s[q], None) for q in ("sign", "blade") if isinstance(s.get(q), dict) and s[q]]
        B += [(p, f["parts"]) for p in f.get("parts") or [] if p.get("t") in on]
    return R


def guessed(t):
    return t.get("src") == "inferred" or t.get("seen") == "inferred"


def behind(t):
    """Is there a newer photo that should show this thing, and no reason why it was not taken?"""
    n, o = t.get("newest"), t.get("older") or {}
    if n and t.get("waiting"):
        return n["date"] >= t["waiting"]["since"]  # (a photo from before the change shows what is gone)
    if not n or not guessed(t) and str(t.get("date", "")) >= n["date"]:
        return False
    return not (o.get("why") in LIMITS["older"] and str(o.get("to", "")) >= n["date"])


def at(t):
    """Where it is, in words."""
    a = t.get("a", t.get("a0"))
    L = t.get("line")
    return f"{a:.0f}" if isinstance(a, (int, float)) else f"{L[0][0]:.0f}" if L else str(t.get("text") or "?")[:20]


DAY = re.compile(r"20\d\d-[01]\d-[0-3]\d")
PLAIN = {"side", "a0", "a1", "o", "line", "top", "top_src", "storeys", "kind", "src", "seen", "waiting", "newest", "older", "date", "cls"}  # all a front may say while nobody has a photo of it


def span(t):
    """-> (a0, a1) of a thing or None"""
    if isinstance(t.get("a0"), (int, float)) and isinstance(t.get("a1"), (int, float)):
        return t["a0"], t["a1"]
    if isinstance(t.get("a"), (int, float)):
        return t["a"], t["a"]
    L = t.get("line")
    return (min(q[0] for q in L), max(q[0] for q in L)) if isinstance(L, list) and L else None


def within(D, c, k, t):
    """Does thing t of the list k lie in the changed area c (metres along, one side or both, all kinds or some)?"""
    s = span(t)
    if c.get("kinds") and k not in c["kinds"] or not s:
        return False
    if s[0] == s[1] and not c["a0"] <= s[0] <= c["a1"] or s[0] < s[1] and min(s[1], c["a1"]) - max(s[0], c["a0"]) <= min(LIMITS["overlap_m"], (s[1] - s[0]) / 2):
        return False
    if not c.get("side"):
        return True
    side = t.get("side")
    if side is None and isinstance(t.get("o"), (int, float)):
        K = min(D["kerbs"], key=lambda q: max(q["a0"] - s[0], s[0] - q["a1"], 0))
        side = "left" if t["o"] > (K["left"] + K["right"]) / 2 else "right"
    return side in (None, c["side"])  # (what lies across the street belongs to both sides)


def left(k, t, since, **witness):
    """The entry of `gone` for a thing that stood there: what, where, since when, on which evidence. Its old form is in git."""
    return {"kind": k, **{x: t[x] for x in ("t", "code", "text", "side", "a", "a0", "a1", "o") if t.get(x) is not None}, "since": since, **witness}


def early(D, c, t, days):
    """The days before the change that something in t still leans on; what hangs on a front has a place and a day of its own. days: {photo: day}."""
    R = set()

    def walk(v):
        if isinstance(v, list):
            for x in v:
                walk(x)
        elif isinstance(v, dict):
            s = span(v)
            if s and v is not t and (s[1] < c["a0"] or s[0] > c["a1"]):
                return
            for k, x in v.items():
                if k in ("newest", "older", "waiting"):
                    continue
                if k == "date" and x or DAY.fullmatch(str(k)):
                    R.add(str(x if k == "date" else k))
                elif k == "photos" and isinstance(x, list):
                    R.update(days.get(str(p), "0000 (photo of unknown day)") for p in x)
                else:
                    walk(x)
    walk(t)
    return sorted(d for d in R if d < c["day"])


def photo_days(v, R=None):
    """{photo: day} as the street's own things say it"""
    R = {} if R is None else R
    for x in v.values() if isinstance(v, dict) else v if isinstance(v, list) else ():
        photo_days(x, R)
    if isinstance(v, dict) and isinstance(v.get("photo"), str) and v.get("date"):
        R[v["photo"]] = v["date"]
    return R


def mixed(D):
    """[(change, list, thing, days)]: what stands in a changed area and leans on a photo from before the change"""
    P, R = photo_days(D), []
    T = {**things(D), "life": [(t, D["life"]) for t in D.get("life") or []]}
    T.pop("boards")  # (looked at with their front)
    for c in D.get("changes") or []:
        R += [(c, k, t, d) for k, V in T.items() for t, _ in V if within(D, c, k, t) and (d := early(D, c, t, P))]
    return R


def looked(D, again):
    """Was the street held against its sources, and are areas that changed free of older photos?"""
    L, E = D.get("looked"), []
    if not isinstance(L, dict) or not all(DAY.fullmatch(str(L.get(k, ""))) for k in ("photos", "osm")):
        return [f"nothing says when newer photos and map changes were last looked for (`looked`): {again}"]
    for k in ("changes", "gone"):
        for c in D.get(k) or []:
            need = {"day": c.get("day" if k == "changes" else "since"), "what": c.get("what" if k == "changes" else "kind")}
            if not isinstance(c, dict) or not span(c) or not DAY.fullmatch(str(need["day"])) or not need["what"] or not any(c.get(q) for q in ("work", "photo", "osm")):
                return [f"{k}: every entry needs its place, day, what it is and one witness (work, photo or osm): {again}"]
    names = set(things(D)) | {"life"}
    E += [f"changes at {c['a0']:.0f}: nobody knows the kinds {sorted(set(c['kinds']) - names)}" for c in D.get("changes") or [] if set(c.get("kinds") or ()) - names]
    for c, k, t, d in mixed(D):
        E.append(f"{k} at {at(t)}: leans on a photo of {d[0]}, but this place changed on {c['day']} ({c['what'][:60]}): {again}")
    for k, V in things(D).items():
        for t, _ in V:
            w, z = t.get("waiting"), t.get("sized")
            if w is not None and (k != "fronts" or not isinstance(w, dict) or not DAY.fullmatch(str(w.get("since", ""))) or not any(w.get(q) for q in ("work", "photo", "osm")) or t.get("src") != "inferred" or set(t) - PLAIN):
                E.append(f"{k} at {at(t)}: `waiting` is for a plain front without photo ({', '.join(sorted(PLAIN - {'waiting'}))}), `src` inferred, with `since` and its witness")
            if z and not str(z.get("date", "")) < str(t.get("date", "")):
                E.append(f"{k} at {at(t)}: `sized` names an older, sharper photo than `photo`; this one is not older")
    from . import works
    return E + [f"{w['name']} changed this street on {day} at {a0:.0f} to {a1:.0f} m, and `changes` does not say so: {again}" for w, day, a0, a1, _ in works.lacking(D)]


def bare(v):
    """Without what only says from when and where a thing is known."""
    if isinstance(v, dict):
        return {k: bare(x) for k, x in v.items() if k not in ("date", "photo", "photos", "newest", "older", "sized", "fresh", "judged", "looked", "asof", "rules")}
    return [bare(x) for x in v] if isinstance(v, list) else v


def seal(text):
    """Short hash of what can be seen of a street (one or more JSON documents in a row), its colours as the game gets them. A day that moves on
    leaves it as it is, and with it the owner's approval; anything visible gives another."""
    from . import colours
    R, i, J = [], 0, json.JSONDecoder()
    while text[i:].strip():
        D, i = J.raw_decode(text, i + len(text[i:]) - len(text[i:].lstrip()))
        R.append(bare(colours.balanced(D)))
    return hashlib.sha256(json.dumps(R, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:12]


def check(D):
    E = looked(D, f"python3 -m pipeline street update AREA {D.get('id', 'STREET')}")
    for k, V in things(D).items():
        V = [t for t, _ in V]

        def say(T, words):
            if T:
                E.append(f"{k}: {len(T)} of {len(V)} {words} (at {', '.join(at(t) for t in T[:12])}{' ...' if len(T) > 12 else ''})")
        say([t for t in V if not guessed(t) and not t.get("date")], "have no day and are not marked `inferred`: street judge --newer finds one")
        say([t for t in V if "newest" not in t], "were not compared with the listed photos (street judge --newer)")
        say([t for t in V if behind(t) and not guessed(t)], "come from an older photo than another that should show them: take the newer, or `older` says why not")
        say([t for t in V if behind(t) and guessed(t)], "are inferred where a listed photo should show them: look at it, or `older` says why it does not help")
        for t in V:
            o = t.get("older")
            if o and (not isinstance(o, dict) or o.get("why") not in LIMITS["older"]):
                E.append(f"{k} at {at(t)}: `older` needs `why` ({', '.join(LIMITS['older'])}) and `to`, the day of the newest photo looked at")
    return E


def asof(D):
    """How old what we show is, in one sentence for the player: the months most things come from, and how much is older. None without days."""
    M = sorted(str(t["date"])[:7] for V in things(D).values() for t, _ in V if t.get("date"))
    if not M:
        return None
    n = {m: M.count(m) for m in M}
    no = lambda m: int(m[:4]) * 12 + int(m[5:7])
    say = lambda m: f"{int(m[5:7])}/{m[:4]}"
    top = max(n, key=lambda m: (n[m], m))
    main = sorted(m for m in n if abs(no(m) - no(top)) < 3 and n[m] >= .5 * n[top])
    old = [m for m in M if m < main[0]]
    years = {m[:4] for m in main}
    s = "theo ảnh tháng " + (" và ".join([str(int(m[5:7])) for m in main[:-1]] + [say(main[-1])]) if len(years) == 1 else " và ".join(map(say, main)))
    if old:
        p = len(old) / len(M)
        much = "vài thứ" if p < .1 else "một phần nhỏ" if p < .25 else "khoảng một phần ba" if p < .4 else "gần một nửa" if p < .5 else "hơn một nửa"
        s += f", {much} từ tháng {say(old[0])}" + (f" đến {say(old[-1])}" if old[-1] != old[0] else "")
    return s
