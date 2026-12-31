"""A second reader looks at a tenth of the things again without seeing the first answers.
street reread make CLUSTER SLUG -> questions and pictures; street reread score CLUSTER SLUG ANSWERS.json -> reread.json
Which things are asked is fixed by each thing's own checksum, so nobody can pick them; as many places where nothing stands
are mixed in, so "yes" to everything fails. A day that moves on changes no checksum. After an update only what is another thing now is asked, and
a few old questions again as a control: `now` in reread.json holds the checksums of all things as they were when a reader last answered."""
import difflib
import hashlib
import json
import random
import re
import unicodedata
from collections import Counter

YESNO = {"trees": "Is there the trunk or stem of a tree or a palm at the red mark? A young or low palm and a clipped little tree count if they stand on a stem; a bush, flowers or grass without one do not. yes or no", "lamps": "Is there a street lamp pole at the red mark? yes or no",
         "covers": "Is there a manhole cover or a drain grating at the red mark on the ground? yes or no",
         "bays": "Does a painted line of a parking bay lie within half a metre of the red mark? yes or no"}
ASK = {**YESNO, "code": "Which one traffic sign or plate is inside the red ring in the middle? If the two views differ, take the one that shows a sign. Give its code from the list in codes.json, or none",
       "storeys": "How many storeys has the house between the two red lines? A number",
       "joint": "Does one house end and the next begin at the red line (within a metre)? yes or no",
       "name": "Which name stands on the shop board in the middle? As written, or an empty text"}


UNREAD = re.compile("^…|not readable")  # a board nobody can read is no question


def plain(s):
    s = unicodedata.normalize("NFD", str(s).replace("đ", "d").replace("Đ", "D"))
    return re.sub(r"[^\w]", "", "".join(c for c in s if not unicodedata.combining(c))).lower()


def joints(D):
    R = []
    for s in ("left", "right"):
        F = sorted((f for f in D["fronts"] if f["side"] == s), key=lambda f: f["a0"])
        R += [(s, round((f["a1"] + g["a0"]) / 2, 2)) for f, g in zip(F, F[1:]) if abs(f["a1"] - g["a0"]) < .8 and not f.get("kind") == g.get("kind") == "fence"]  # (two lengths of fence are no houses)
    return R


def mark(*v):
    h = hashlib.sha256(json.dumps(v, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:10]
    return "x" + h[1:] if h.isdigit() else h  # (ten digits would be read as a phone number)


def askable(D):
    """-> {kind: [{a, o | side, true, id}]}: everything of the street a second reader could be asked about"""
    L = D["length"]
    P = {}
    seen = lambda t: t.get("src") != "inferred" and t.get("photo") != "google_look"  # (no picture to show the reader: check lists them)
    for k in ("trees", "lamps", "covers"):
        P[k] = [dict(a=t["a"], o=t["o"], true="yes") for t in D.get(k, []) if seen(t) and 0 < t["a"] < L]
    P["bays"] = [dict(a=t["a"], o=round((t["o0"] + t["o1"]) / 2, 2), true="yes") for t in D.get("bays", []) if seen(t)]
    P["code"] = [dict(a=t["a"], o=t["o"], y=t.get("y"), true=t["code"]) for t in D.get("signs", []) if seen(t) and t.get("code") and t["code"] != "text"]  # (an advertising panel is no traffic sign: "none" would be the right answer)
    P["storeys"] = [dict(a=f["a0"], a1=f["a1"], side=f["side"], true=str(f["storeys"])) for f in D["fronts"] if seen(f) and f.get("storeys") and 2.5 < f["a1"] - f["a0"] < 12]
    P["name"] = [dict(a=round((s["a0"] + s["a1"]) / 2, 2), side=f["side"], true=s["sign"]["text"]) for f in D["fronts"] for s in f.get("shops", []) if s.get("sign") and len(plain(s["sign"].get("text", ""))) > 2 and not UNREAD.search(s["sign"]["text"] + " " + s["sign"].get("gaps", ""))]
    P["joint"] = [dict(a=a, side=s, true="yes") for s, a in joints(D)]
    return {k: [dict(p, id=mark(k, p)) for p in P[k]] for k in sorted(P) if P[k]}


def sample(D, share=.1, now=None):
    """[{q, kind, a, o | side, true}]; now: the checksums of the last reading, then everything that is not among them is asked as well"""
    L = D["length"]
    side = lambda a: min(D["kerbs"], key=lambda k: max(k["a0"] - a, a - k["a1"], 0))
    R = []
    for k, V in askable(D).items():
        V = sorted(V, key=lambda p: p["id"])
        pick = V[:max(3, round(len(V) * share))]
        pick += [p for p in V[len(pick):] if now is not None and p["id"] not in now]
        if k in YESNO or k == "joint":  # empty places, 3 m and more from every thing of the kind
            for p in pick:
                rng = random.Random(p["id"])
                for _ in range(60):
                    a = round(rng.uniform(4, L - 4), 1)
                    q = side(a)
                    far = 1.8 if k == "joint" else 1.2 if k == "bays" else 3
                    ends = [e for f in D["fronts"] if f["side"] == p["side"] for e in (f["a0"], f["a1"])] if k == "joint" else []  # (a house that ends beside open ground ends too: a reader rightly says yes there)
                    if all(abs(a - e) >= far for e in ends) and all(abs(a - v["a"]) >= far or ("side" in v and v["side"] != p.get("side")) for v in V):
                        s = 1 if p.get("o", 0) > (q["left"] + q["right"]) / 2 else -1
                        o = (q["left"] + .7 if s > 0 else q["right"] - .7) if k in ("trees", "lamps") else p.get("o")
                        R.append(dict(kind=k, a=a, true="no", q=mark(k, a, "empty", p["id"]), **({"side": p["side"]} if "side" in p else {"o": round(o, 2)})))
                        break
        R += [dict(kind=k, q=p["id"], **{x: v for x, v in p.items() if x != "id"}) for p in pick]
    return sorted(R, key=lambda q: q["q"])


def todo(D, R, control=5):
    """The questions still to be answered after an update, with a few answered ones as a control"""
    S, got = sample(D, now=R.get("now")), R.get("answers", {})
    old = [q for q in S if q["q"] in got]
    return S if len(old) == len(S) else [q for q in S if q["q"] not in got] + old[:control]


def same(kind, x, y):
    if kind == "name":
        a, b = plain(x), plain(y)
        L = str(x).split(" / ")  # the board's lines, and what they give together from the top
        if b and any(difflib.SequenceMatcher(None, plain(t), b).ratio() > .8 for i in range(len(L)) for t in (L[i], "".join(L[:i + 1]))):
            return True
        W = lambda s: [plain(w) for w in str(s).split() if len(plain(w)) > 3]
        return bool(a and b) and (difflib.SequenceMatcher(None, a, b).ratio() > .8 or any(difflib.SequenceMatcher(None, p, q).ratio() > .8 for p in W(x) for q in W(y)))
    return plain(x) == plain(y)


def agreement(D, got, now=None):
    n, ok = Counter(), Counter()
    for q in sample(D, now=now):
        if q["q"] in got:
            n[q["kind"]] += 1
            ok[q["kind"]] += same(q["kind"], q["true"], got[q["q"]])
    return {k: (ok[k], n[k]) for k in n}


def sheet(D, S=None):
    return [dict(q=q["q"], ask=ASK[q["kind"]], picture=q["q"] + ".jpg", answer="") for q in (sample(D) if S is None else S)]
