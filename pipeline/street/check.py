"""The gate for street data, the same on your machine and in CI. Standard library only, no network, no secrets; it reads
data files and runs nothing out of them. python -m pipeline street check [CLUSTER] | --ci BASE HEAD [--labels a,b]"""
import json
import math
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

from . import dated, rules

try:
    from . import colours  # docs/STREET_COLOURS.md
except ImportError:
    colours = None  # nothing passes without it (tones)
from .measure.metres import FRAME, scale
from .rules import KINDS, LIMITS

ROOT = Path(__file__).resolve().parents[2]
DATA = "web/data/game/measured/"
CLUSTER = re.compile(r"[a-z]{2,5}-\d{2,3}-\d{2,3}")
OWN = re.compile(rf"{DATA}({CLUSTER.pattern})/(claim|entry|reread|built|[a-z0-9][a-z0-9-]{{0,60}})\.json|{DATA}({CLUSTER.pattern})/proof/[a-z0-9-]+\.svg")
ITEMS = ("fronts", "trees", "pits", "lamps", "signs", "marks", "covers", "bays", "furniture", "paving", "ramps")
UNREAD = ("signs", "lamps", "covers", "furniture")  # the finder is wrong here too often to stand unread (docs/STREET_RULES.md, Changes)
SRC = {"auto", "read", "measured", "inferred"}
SOURCES = {"mapillary", "kartaview", "osm", "overture", "openbuildings", "web"}  # closed sources are not on the list, so they are refused
PHOTO = re.compile(r"\d{13,20}|karta-\d{8,12}")  # Mapillary (longer than any phone number) or KartaView
STRETCH = re.compile(r"\d{1,12}[-:/.\d]{0,60}")
DATE = re.compile(r"20\d\d-[01]\d-[0-3]\d")
OSM = re.compile(r"(node|way|relation)/\d{1,12}")
NOTES = ("claim.json", "entry.json", "reread.json", "built.json")  # beside the streets
KEYS = {"id", "asof", "name", "axis", "length", "day", "kerbs", "openings", "zebra", "tactile", "cables", "across", "life", "inferred", "sources", "rules", "frame", "complete", "stretches", "city", "place", "night",
        # ground, corners and houses in the side streets: the game's finer fields (docs/DATA_CONTRACTS.md, "Measured streets")
        "kerb_line", "kerb_form", "corners", "crosses", "section", "profile", "a0", "a1", "side_streets", "side_fronts", "centre", "footpath_line", "drains", "manholes",
        "looked", "changes", "gone", "tree_pits", "verges", "yards", "earth", "patches", "lights", "busy", "colours", *ITEMS}
PHONE = re.compile(r"(?:\+?\d[ .()\-]*){8,}")
ODD = re.compile(r"[<>\x00-\x08\x0b\x0c\x0e-\x1f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|https?://|www\.", re.I)


def phone(s):
    """Eight figures in a row that are no day and no measured length (193.7-195.0)."""
    return PHONE.search(re.sub(r"\d+\.\d+-\d+\.\d+", "x", DATE.sub("x", s)))


def num(v, lo, hi):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and lo <= v <= hi


def strings(v):
    if isinstance(v, str):
        yield v
    elif isinstance(v, dict):
        for k, x in v.items():
            yield k
            if k == "photos" and isinstance(x, dict):  # (the gain of each photo, by its id)
                yield from (q for q in x if not PHOTO.fullmatch(q))
                yield from strings(list(x.values()))
            elif not (k in ("sha", "rules") and re.fullmatch(r"[\da-f]{12}", str(x)) or k == "photo" and PHOTO.fullmatch(str(x)) or k == "photos" and isinstance(x, list) and all(PHOTO.fullmatch(str(q)) for q in x) or k in ("date", "day", "since") and DATE.fullmatch(str(x)) or k == "osm" and OSM.fullmatch(str(x)) or k == "stretches" and isinstance(x, list) and all(STRETCH.fullmatch(str(q)) for q in x)):
                yield from strings(x)
    elif isinstance(v, list):
        for x in v:
            yield from strings(x)


def kerb(D, a):
    return min(D["kerbs"], key=lambda k: max(k["a0"] - a, a - k["a1"], 0))


def edge(D, a, side):
    """Where the kerb runs beside a: the drawn line where there is one (a corner is round), else the straight piece."""
    P = (D.get("kerb_line") or {}).get(side) or []
    for p, q in zip(P, P[1:]):
        if p[0] <= a <= q[0]:
            return p[1] + (q[1] - p[1]) * (a - p[0]) / ((q[0] - p[0]) or 1)
    return kerb(D, a)[side]


def mid(f):
    return (f["a0"] + f["a1"]) / 2 if "a0" in f else f["a"]


def pick(v, path):
    """Everything at a path of kinds.json: "fronts:parts:t=blade|bottlesign" = the parts of all fronts whose t is one of these."""
    V = [v]
    for k in path.split(":"):
        k, _, want = k.partition("=")
        V = [y for x in V if isinstance(x, dict) and x.get(k) not in (None, "", []) for y in ([x] if want and str(x[k]) in want.split("|") else [] if want else x[k] if isinstance(x[k], list) else [x[k]])]
    return V


def complete(D):
    """No kind may be left out silently: the table of counts, and the fields each kind must have."""
    E, C = [], D.get("complete")
    if not isinstance(C, dict):
        return ["the table `complete` is missing: every kind of docs/STREET_RULES.md with its counts, or none / not visible"]
    E += [f"complete: nobody knows the kind {k}" for k in sorted(set(C) - set(KINDS))]
    for k, r in KINDS.items():
        c = C.get(k)
        V = [x for p in r["in"] for x in pick(D, p) if not (isinstance(x, dict) and x.get("waiting"))]  # (nobody can count what has no photo yet)
        for f in r["need"]:
            n = sum(not (isinstance(x, dict) and x.get(f) not in (None, "")) for x in V)
            if n:
                E.append(f"{k}: {n} of {len(V)} without `{f}`")
        if not isinstance(c, dict) or c.get("state") not in ("counted", "none", "not visible"):
            E.append(f"complete: {k} is not mentioned: counted, none, or not visible (and why)")
            continue
        if c["state"] == "not visible" and not str(c.get("note") or "").strip():
            E.append(f"complete: {k} is not visible, but `note` does not say where and why")
        if c["state"] == "none" and V:
            E.append(f"complete: {k} says none, the file holds {len(V)}")
        if c["state"] != "counted":
            continue
        if c.get("final") != len(V):
            E.append(f"complete: {k} says {c.get('final')}, the file holds {len(V)}")
        if r["twice"]:
            a, b = c.get("first"), c.get("second")
            if not num(a, 0, 1e5) or not num(b, 0, 1e5):
                E.append(f"complete: {k} needs two independent counts")
            elif max(abs(x - len(V)) for x in (a, b)) > max(LIMITS["recount_n"], LIMITS["recount_share"] * len(V)) and not str(c.get("note") or "").strip():
                E.append(f"complete: {k} was counted {a} and {b}, the file holds {len(V)}: `note` must say why")
    for i, f in enumerate(D["fronts"]):
        if isinstance(f, dict) and not f.get("no") and not f.get("waiting") and f.get("kind") not in ("wall", "hoarding", "fence"):
            E.append(f"fronts[{i}]: no house number, not even \"not readable\"")
    return E


def alike(D):
    """Signs assessed one by one differ. One build for nearly all of them is a habit of the reader until somebody has looked again."""
    M = [s["sign"].get("make") for f in D["fronts"] for s in f.get("shops") or [] if s.get("sign") and s["sign"].get("seen") == "photo"]
    k = max(set(M), key=M.count) if M else None
    if len(M) >= LIMITS["alike_n"] and M.count(k) > LIMITS["alike_share"] * len(M):
        return [f"{M.count(k)} of {len(M)} signs are said to be built alike ({k}): look at each again before this is approved"]
    return []


def made(D):
    """What a front and its boards are made of, how deep they are, and whether storeys and names have a second witness."""
    E = []

    def one(w, t, need):
        if t.get("seen") not in LIMITS["seen"]:
            E.append(f"{w}: `seen` must say photo, inferred or unknown")
            return
        for k in ("mat", "age", "make", "body", "mount"):
            if t.get(k) is not None and t[k] not in LIMITS[k]:
                E.append(f"{w}: {k} {t[k]!r} is not on the list in limits.json")
        if set(t.get("stains") or []) - set(LIMITS["stains"]):
            E.append(f"{w}: unknown stains {t['stains']}")
        if t["seen"] == "unknown":
            return
        lack = [k for k in need if t.get(k) is None] + (["lit"] if "make" in need and "lit" not in t else [])
        if lack:
            E.append(f"{w}: without " + ", ".join(lack))
        if t.get("lit") not in ("on", "off", None):
            E.append(f"{w}: lit is on, off or null")

    for i, f in enumerate(D["fronts"]):
        if not isinstance(f, dict) or not isinstance(f.get("shops", []), list) or f.get("waiting"):
            continue
        house = f.get("kind") not in ("wall", "hoarding", "fence")
        one(f"fronts[{i}]", f, ("mat", "age", "reveal") if house else ("mat", "age"))
        for s in f.get("shops", []):
            b = s.get("sign") if isinstance(s, dict) else None
            if not isinstance(b, dict) or not b:
                continue
            w = f"fronts[{i}], board {str(b.get('text', ''))[:20]!r}"
            one(w, b, ("make", "body", "depth", "raise", "age", "mount"))
            m = b.get("mat_seen") or b
            if b.get("seen") == "photo" and not (m.get("photo") and m.get("date")):
                E.append(f"{w}: assessed on which photo, of which day? else `seen`: inferred")
            if b.get("seen") == "inferred" and (b.get("make") not in LIMITS["plain"] or b.get("raise") or b.get("lit") == "on"):
                E.append(f"{w}: nobody has seen how it is built, so it gets the plainest common build ({', '.join(LIMITS['plain'])}), flat and unlit")
            if b.get("seen") == "unknown":
                E.append(f"{w}: not assessed: look at it, or `seen`: inferred with a plain build")
            if b.get("text") and b.get("src") != "inferred" and b.get("readers") not in (1, 2):
                E.append(f"{w}: `readers` must say how many read these words, each without the other's answer")
            if b.get("text") and b.get("readers") == 1 and not b.get("doubt"):
                E.append(f"{w}: only one reader has these words: `doubt`: true, or leave them out")
        n = f.get("storeys")
        if house and n and f.get("src") != "inferred":
            top = f.get("top")
            tall = num(top, 1, 500) and f.get("top_src") != "storeys" and LIMITS["storey_m"][0] <= top / n <= LIMITS["storey_m"][1]
            if not tall and len({str(q) for q in f.get("photos") or []}) < 2:
                E.append(f"fronts[{i}]: {n} storeys need a second witness: a measured height that fits, or two `photos`; else src inferred")
    return E


def street(D):
    """Everything wrong with one street's data, as sentences."""
    E = []
    for k in ("id", "name", "axis", "length", "kerbs", "fronts", "sources", "inferred"):
        if k not in D:
            return [f"field {k} is missing"]
    if set(D) - KEYS:
        E.append(f"fields nobody asked for: {sorted(set(D) - KEYS)}")
    if not (isinstance(D["axis"], list) and len(D["axis"]) > 1 and all(isinstance(p, list) and len(p) == 2 and num(p[0], 102, 110) and num(p[1], 8, 24) for p in D["axis"])):
        return ["axis must be [lon, lat] points in Vietnam"]
    if not num(D["length"], 5, 3000) or not D["kerbs"] or not all(isinstance(k, dict) and all(num(k.get(q), -200, 3200) for q in ("a0", "a1", "left", "right")) for k in D["kerbs"]):
        return ["length or kerbs are not usable"]
    if not isinstance(D["sources"], list) or set(map(str, D["sources"])) - SOURCES:
        E.append(f"sources must come from the fixed list {sorted(SOURCES)}")
    if D.get("rules") != rules.version():
        E.append(f"checked by the rules {D.get('rules')}, the newest are {rules.version()}; since then: " + "; ".join(rules.changed(D.get("rules"))))
    if D.get("frame") != FRAME:
        E.append(f"`frame` must say {FRAME!r}: metres of another earth are off by half a per cent")
    E += complete(D)
    L = D["length"]
    text = [s for s in strings(D)]
    for s in text:
        if ODD.search(s):
            E.append(f"text with markup, a link or hidden characters: {s[:40]!r}")
        elif len(s) > 200:
            E.append(f"text longer than 200 characters: {s[:40]!r}")
        elif phone(s):
            E.append(f"looks like a phone number: {s[:4]}...")
    n = guess = 0
    for key in ITEMS:
        V = D.get(key, [])
        if not isinstance(V, list):
            E.append(f"{key} must be a list")
            continue
        for i, t in enumerate(V):
            w = f"{key}[{i}]"
            if not isinstance(t, dict) or not (num(t.get("a"), -40, L + 40) or (num(t.get("a0"), -40, L + 40) and num(t.get("a1"), -40, L + 40))):
                E.append(f"{w}: no place along the street")
                continue
            n += 1
            guess += t.get("src") == "inferred"
            if t.get("src") not in SRC:
                E.append(f"{w}: src must be one of {sorted(SRC)}")
            if t.get("src") == "inferred":
                continue
            if t.get("src") == "auto" and key in UNREAD:
                E.append(f"{w}: not judged: only the machine has seen it (street judge)")
            if not DATE.fullmatch(str(t.get("date", ""))):
                E.append(f"{w}: no date on which it was seen")
            if not PHOTO.fullmatch(str(t.get("photo", ""))):
                E.append(f"{w}: no source photo id")
            if not num(t.get("conf"), 0, 1):
                E.append(f"{w}: not judged: no certainty (conf 0 to 1, see judge.py)")
    share = round(guess / n, 2) if n else 0
    if not num(D["inferred"], 0, 1) or abs(D["inferred"] - share) > .011:
        E.append(f"stated share of guessed items {D['inferred']}, counted {share}")
    if any("no place" in e or "must be a list" in e for e in E):
        return E
    E += made(D) + dated.check(D)
    # geometry
    K = sorted(D["kerbs"], key=lambda k: k["a0"])
    mouths = D.get("openings", [])
    for k in K:
        if not LIMITS["road_m"][0] <= k["left"] - k["right"] <= LIMITS["road_m"][1]:
            E.append(f"road {k['left'] - k['right']:.1f} m wide at {k['a0']:.0f}")
    for p, q in zip(K, K[1:]):
        for s in ("left", "right"):
            if abs(p[s] - q[s]) > LIMITS["kerb_step_m"] and not any(m["a0"] - 5 < q["a0"] < m["a1"] + 5 for m in mouths):
                E.append(f"{s} kerb jumps {abs(p[s] - q[s]):.1f} m at {q['a0']:.0f} with no side street there")
    F = D["fronts"]
    for i, f in enumerate(F):
        if f.get("side") not in ("left", "right") or not num(f.get("a0"), -40, L + 40) or not num(f.get("a1"), -40, L + 40) or f["a1"] - f["a0"] < .8:
            E.append(f"fronts[{i}]: needs side and a0 < a1 (at least 0.8 m)")
            continue
        if not num(f.get("top", 0) or 0, 0, 500):
            E.append(f"fronts[{i}]: height {f.get('top')}")
        for m in mouths:
            if m["side"] == f["side"] and min(f["a1"], m["a1"]) - max(f["a0"], m["a0"]) > LIMITS["overlap_m"]:
                E.append(f"fronts[{i}] stands across the side street at {m['a0']:.0f}-{m['a1']:.0f} {m['side']}")
        for j, g in enumerate(F[:i]):
            if g.get("side") == f["side"] and num(g.get("a0"), -40, L + 40) and num(g.get("a1"), -40, L + 40) and min(f["a1"], g["a1"]) - max(f["a0"], g["a0"]) > LIMITS["overlap_m"]:
                E.append(f"fronts[{i}] and [{j}] overlap at {max(f['a0'], g['a0']):.0f}")
    for key in ("trees", "lamps", "signs", "furniture"):
        V = [t for t in D.get(key, []) if num(t.get("o"), -100, 100)]
        for i, t in enumerate(V):
            if 3 < mid(t) < L - 3 and edge(D, mid(t), "right") + .3 < t["o"] < edge(D, mid(t), "left") - .3 and not t.get("in_road"):
                E.append(f"{key} at {mid(t):.1f}, {t['o']:.1f} stands in the carriageway")
            if key in LIMITS["apart_m"]:
                for q in V[:i]:
                    if math.hypot(mid(q) - mid(t), q["o"] - t["o"]) < LIMITS["apart_m"][key]:
                        E.append(f"{key}: two within {LIMITS['apart_m'][key]} m at {mid(t):.1f}")
    return E + tones(D)


def world(D, a, o):
    """(a, o) -> metres east and north of the first axis point. ponytail: plain corners, the game rounds a bend over 8 m."""
    x0, y0 = D["axis"][0]
    kx, ky = scale(y0)
    P = [((x - x0) * kx, (y - y0) * ky) for x, y in D["axis"]]
    s = 0.
    for i, (p, q) in enumerate(zip(P, P[1:])):
        d = math.dist(p, q)
        if d and (a <= s + d or i == len(P) - 2):
            u = ((q[0] - p[0]) / d, (q[1] - p[1]) / d)
            return p[0] + u[0] * (a - s) - u[1] * o, p[1] + u[1] * (a - s) + u[0] * o
        s += d


def lonlat(D, a, o):
    x, y = world(D, a, o)
    x0, y0 = D["axis"][0]
    kx, ky = scale(y0)
    return x0 + x / kx, y0 + y / ky


def joins(files):
    """Streets that meet: nothing stands twice at a shared corner, and a street cut between two clusters goes on where it stopped. files: {path: data}"""
    E = []
    P = {}
    KX, KY = scale(next(iter(files.values()))["axis"][0][1]) if files else (1, 1)
    for f, D in files.items():
        for key in ("trees", "lamps", "signs"):
            for t in D.get(key, []):
                if num(t.get("o"), -100, 100):
                    x, y = lonlat(D, mid(t), t["o"])
                    P.setdefault(key, []).append((f, x * KX, y * KY, t))
    for key, V in P.items():
        for i, p in enumerate(V):
            for q in V[:i]:
                if p[0] != q[0] and math.hypot(p[1] - q[1], p[2] - q[2]) < LIMITS["twice_m"]:
                    E.append(f"{key} at {mid(p[3]):.1f} of {Path(p[0]).stem} and {mid(q[3]):.1f} of {Path(q[0]).stem} are the same thing: only the owner of the junction keeps it")
    L = list(files.items())
    for i, (f, D) in enumerate(L):
        for g, G in L[:i]:
            if D["name"] != G["name"]:
                continue
            for (A, ea), (B, eb) in (((D, 0), (G, 1)), ((G, 0), (D, 1))):  # A starts where B ends
                p, q = A["axis"][0], B["axis"][-1]
                if math.hypot((p[0] - q[0]) * KX, (p[1] - q[1]) * KY) < 1:
                    a, b = kerb(A, 0), kerb(B, B["length"])
                    for s in ("left", "right"):
                        if abs(a[s] - b[s]) > LIMITS["join_m"]:
                            E.append(f"{D['name']}: the {s} kerb is {abs(a[s] - b[s]):.2f} m apart where {Path(f).parent.name} and {Path(g).parent.name} meet (limit {LIMITS['join_m']})")
    return E


def second(R, D):
    """The second reader's sheet (reread.json): right items asked, enough agreement per kind."""
    from .reread import agreement, askable, sample
    E = []
    want = {q["q"] for q in sample(D)}
    got = R.get("answers", {})
    new = {p["id"] for V in askable(D).values() for p in V} - set(R["now"]) if "now" in R else ()
    if new:
        E.append(f"second reading: {len(new)} things are others since it was made: street reread make asks about those only")
    if want - set(got):
        E.append(f"second reading: {len(want - set(got))} of {len(want)} questions without an answer")
    for kind, (ok, n) in agreement(D, got).items():
        lim = LIMITS["second"].get(kind)
        if lim and n >= LIMITS["second_min_n"] and ok / n < lim:
            E.append(f"second reading: {kind} agrees in {ok} of {n}, needed {lim:.0%}")
    return E


def scene(R, text):
    """The report on the built scene (built.json): made from this very data (but for its days), and nothing open in it."""
    if not isinstance(R, dict) or not all(isinstance(R.get(k), dict) for k in ("kinds", "missing", "extra")):
        return ["not compared with the built scene (tools/street_scale.py --built)"]
    if R.get("sha") != dated.seal(text):
        return ["the built scene was compared with other data: run tools/street_scale.py --built again"]
    E = [f"{k} is in the data, the built scene shows none of it" for k, v in R["kinds"].items() if v[0] and not v[1] and not any(str(why).strip() for w, why in R["missing"].items() if w.startswith(k + " "))]
    for k, word in (("missing", "not in the built scene"), ("extra", "in the built scene but not in the data")):
        n = [w for w, why in R[k].items() if not str(why).strip()]
        if n:
            E.append(f"{len(n)} things {word} and no reason given: {'; '.join(n[:5])}")
    return E


def paths(names, labels=()):
    """Which files a street PR may touch: those of its own cluster. None if this is no street PR."""
    mine = [f for f in names if re.match(rf"{DATA}{CLUSTER.pattern}/", f)]
    if not mine:
        return None, []
    ids = {f[len(DATA):].split("/")[0] for f in mine}
    E = []
    if len(ids) > 1:
        E.append(f"one cluster a PR, not {sorted(ids)}")
    E += [f"a street PR may not change {f}: code and lists go another way" for f in names if f not in mine]
    E += [f"not a file of a cluster: {f}" for f in mine if not OWN.fullmatch(f)]
    return sorted(ids)[0], E


def cluster(files, labels=None):
    """files: {path under the cluster's folder: text}. labels: None on your own machine."""
    E, W, S = [], [], {}
    for f, t in files.items():
        n = Path(f).name
        if len(t) > 3_000_000:
            E.append(f"{n}: larger than 3 MB")
        elif f.endswith(".svg"):
            if re.search(r"<\s*(script|image|foreignObject|use|a|style|iframe)\b|\bon\w+\s*=|href|url\(|<!", t, re.I):
                E.append(f"{n}: a proof picture may hold only lines, shapes and text")
        else:
            try:
                D = json.loads(t, parse_constant=lambda c: math.nan)
                if not isinstance(D, dict):
                    raise ValueError
            except (ValueError, RecursionError):
                E.append(f"{n}: not a JSON object")
                continue
            if n in NOTES:
                if any(ODD.search(s) or len(s) > 300 or phone(s) for s in strings(D) if not re.fullmatch(r"\d{3}-[\da-f]{6}|20\d\d-\d\d-\d\d|(?=.*[a-fx])[\da-fx]{10}", s)):
                    E.append(f"{n}: text that does not belong there")
                S[n] = D
                continue
            try:
                e = street(D)
            except (KeyError, TypeError, AttributeError, IndexError) as x:
                e = [f"fields of the wrong kind ({type(x).__name__}: {x})"]
            E += [f"{n}: {x}" for x in e]
            S[f] = D
    st = {f: D for f, D in S.items() if f not in NOTES}
    if "claim.json" not in S:
        E.append("claim.json is missing: start with `street claim`")
    if st:
        if not E:
            E += joins(st) + colours.seams({Path(f).stem: D for f, D in st.items()})
        R = S.get("reread.json", {})
        for f, D in st.items():
            r = R.get(Path(f).stem)
            if not isinstance(r, dict):
                E.append(f"{Path(f).name}: no second reading (street reread)")
            elif not any(Path(f).name in e for e in E):
                try:
                    E += [f"{Path(f).name}: {x}" for x in second(r, D)]
                except (KeyError, TypeError, AttributeError):
                    E.append(f"reread.json: {Path(f).stem} is not usable")
            try:
                W += [f"{Path(f).name}: {x}" for x in alike(D)]
            except (KeyError, TypeError, AttributeError):
                pass  # (said above)
            try:
                E += [f"{Path(f).name}: {x}" for x in scene(S.get("built.json", {}).get(Path(f).stem), files[f])]
            except (KeyError, TypeError, AttributeError, IndexError):
                E.append(f"built.json: {Path(f).stem} is not usable")
            if not any(p.endswith(f"{Path(f).stem}-plan.svg") for p in files):
                E.append(f"{Path(f).name}: no proof picture")
        if labels is not None and "entry-passed" not in labels:
            E.append("the entry test of this builder is not graded yet (label entry-passed, set by a maintainer)")
        elif labels is None:
            W.append("the entry test is graded by a maintainer: without the label entry-passed CI stays red")
    return E, W


def tones(D):
    """Brightness and colour are the same over the whole game: colours are balanced one way, lie in their material's range and bring no light."""
    if colours is None or not D.get("colours"):
        return ["colours are not balanced yet (docs/STREET_COLOURS.md)"]
    if "done" in D["colours"]:
        return ["the data keeps colours as they were read, with the gain of each photo beside them (`colours.photos`)"]
    return colours.check(D)


def git(*a, cwd=ROOT):
    return subprocess.run(["git", *a], cwd=cwd, capture_output=True, text=True, check=True).stdout


def ci(base, head, labels, draft=False, title=None, cwd=ROOT):
    """Reads the PR as data (git show), runs only the code of the base branch."""
    names = [f for f in git("diff", "--name-only", "--no-renames", "-z", f"{base}...{head}", cwd=cwd).split("\0") if f]
    cid, E = paths(names, labels)
    if cid is None:
        print("no street data in this PR: nothing to check")
        return 0
    if title is not None and not re.match(rf"\[street\] {cid}\b", title):
        E.append(f"the title must begin with [street] {cid}, so that everybody sees who holds it")
    modes = {l.split("\t")[1]: l.split()[0] for l in git("ls-tree", "-r", head, "--", DATA, cwd=cwd).splitlines()}
    E += [f"{f}: only plain files" for f in modes if f.startswith(DATA + cid + "/") and modes[f] != "100644"]
    if any(not l for l in git("log", "--no-merges", "--format=%(trailers:key=Signed-off-by,valueonly,separator=%x2C)", f"{base}..{head}", cwd=cwd).split("\n")[:-1]):
        E.append("every commit needs the person's sign-off (git commit -s; what it confirms: docs/CONTRIBUTING.md, Your sign-off)")
    if draft and not E:
        print("a draft: only the files it touches are checked")
    elif not E:
        pre = DATA + cid + "/"
        F = {f[len(pre):]: git("show", f"{head}:{f}", cwd=cwd) for f in modes if f.startswith(pre)}
        e, _ = cluster(F, labels)
        E += e
        others = {}
        for f in modes:
            if OWN.fullmatch(f) and f.endswith(".json") and Path(f).name not in NOTES:
                try:
                    others[f] = json.loads(git("show", f"{head}:{f}", cwd=cwd))
                except ValueError:
                    pass
        if not E:
            E += [x for x in joins(others)]
    return report(cid, E, [])


def report(cid, E, W):
    for k, n in Counter(E).items():
        print("  NO   " + re.sub(r"[^\x20-\x7e\u00a0-\u1eff]", "?", k) + (f"  (x{n})" if n > 1 else ""))
    for w in W:
        print("  note " + w)
    print(f"{cid}: " + (f"{len(E)} things to put right" if E else "passes"))
    return 1 if E else 0


def main(a):
    if a[:1] == ["--ci"]:
        lab = a[a.index("--labels") + 1].split(",") if "--labels" in a else []
        return ci(a[1], a[2], lab, "--draft" in a, a[a.index("--title") + 1] if "--title" in a else None)
    ids = [x for x in a if CLUSTER.fullmatch(x)] or sorted(p.name for p in (ROOT / DATA).glob("*-*-*") if CLUSTER.fullmatch(p.name))
    if not ids:
        print("no cluster in web/data/game/measured yet")
        return 0
    bad = 0
    for c in ids:
        d = ROOT / DATA / c
        if not d.is_dir():
            print(f"{c}: no folder {DATA}{c}")
            bad = 1
            continue
        bad |= report(c, *cluster({str(p.relative_to(d)): p.read_text() for p in sorted(d.rglob("*")) if p.is_file()}))
    return bad


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
