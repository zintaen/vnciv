"""Things that came without a photo id or without a certainty, and small things only the machine has seen: finds the photos that show each best and lays them out for a reader.
judge.py ask street.json FOLDER [KIND ...]     sheets of 8 things, two looks each: left a photo of the day the file names, right the best of another day;
                                               red = where the file puts it. Writes FOLDER/questions.json
judge.py ask street.json FOLDER [KIND ...] --newer     the things `check` finds on an older photo than need be (measure/newest.py mark first): left the
                                               photo the file goes by, right the newest that should show it. Look at the right one: it shows the
                                               thing as the file has it: {q, conf, look: 2}; it is different: "set" or "gone"; it does not help:
                                               "older": "hidden" | "blurred" | "too far" | "out of frame" | "dark", and nothing else is changed
                                               What compare.py found to be the same is answered already in answers.json (fronts only; the rest is not
                                               even shown): glance over it for something NEW beside the old, else leave the answer
judge.py put street.json FOLDER                writes FOLDER/answers.json [{q, conf 0 to 1, look: 1 | 2, note, err}] into the street: conf, photo, date (and err,
                                               metres, where the looks disagree about the place).
    "gone": true: there is no such thing here and never was, it is taken out; "left": true: it stood there and is no longer there on look 2: taken
    out, and `gone` of the street keeps what stood where, since when, by which photo; "changed": true (with "set"): it is another one now (new
    board, new paint), so nothing of the old photo holds any more; "shape": {"a0", "a1", "side", "what"}: the place itself is another one now
    (pulled down, built, kerb moved): the stretch is entered in `changes` from the day of look 2 on, and waits to be measured again; "set": {"code": "P.130"}: what it really is.
    conf is what the reader sees, not what the file says: is this thing there, of this kind, at the red mark? conf null: nobody can tell from
    these looks; the thing stays without certainty and `check` names it. The reader's note is kept where conf is under 0.6.
judge.py move street.json FOLDER               for things that stand beside their red mark: an answer with "rays": [[q, look, x, y], ...], the thing's own
    pixel in two or more looks (x, y inside the 470 pixel tile, looks of other questions count too), is put where the rays meet; things
    that lie on the ground take "shift": [look, x, y, x2, y2] (the drawn point x, y belongs at x2, y2), "outline": [look, x, y, ...] (its four
    corners), "at": [q, look, x, y] (its foot; one look is enough where the foot is seen), or "like": q (the same shift as that question; for rows read from one photo). "y": false leaves the height as it is (the ray points at the pole). Rays that miss each other by more than 0.4 m or meet under 10 degrees move nothing."""
import json
import math
import sys
import unicodedata
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parents[3])]
from pipeline.street import dated  # noqa: E402

HIGH = {"trees": 2.2, "lamps": 3.5, "signs": 0, "furniture": .6}  # metres over the ground where the look is aimed
KINDS = ("signs", "lamps", "marks", "covers", "pits", "ramps", "trees", "furniture", "bays", "paving", "fronts")
S, N = 470, 8


# What the finder says of these is right too seldom to stand unread (two streets: 26 of 74 covers, 5 of 73 sign codes, 20 of 25 lamps), and its
# own certainty does not tell right from wrong. Trees (40 of 43) are asked only without photo or certainty.
UNREAD = ("signs", "lamps", "covers", "furniture")


def lacks(k, t):
    return t.get("src") != "inferred" and (t.get("conf") is None or not t.get("photo") or t.get("src") == "auto" and k in UNREAD)


def ask(src, out, kinds, skip=0, newer=False):
    sys.path.append(str(Path(__file__).resolve().parent))
    import cfg
    import numpy as np
    from flat import F, allcams, sees
    from geo import ao
    from look import world
    from PIL import Image, ImageDraw
    from surface import ground_z, kl, kr
    from towers import view
    D, out = json.load(open(src)), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    C = [c for c in allcams(True) if c.light > 25 and (cfg.DIR / "joint/im" / c.name).exists()]

    def P(a, o, z=0):
        w = world(a, o)  # (the file is in the game's frame, the ground in the measuring one)
        return np.r_[w, float(ground_z(*ao(*w))[0]) + z]

    def shape(k, t):
        """-> the point to look at, the lines to draw"""
        if k == "fronts":
            m, h = (t["a0"] + t["a1"]) / 2, min(t.get("top") or 4, 12)
            return P(m, t["o"], h / 2), [[P(a, t["o"], z) for z in (0, h)] for a in (t["a0"], t["a1"])]
        if k == "ramps":
            o = t.get("o", (kl if t["side"] == "left" else kr)((t["a0"] + t["a1"]) / 2))
            return P((t["a0"] + t["a1"]) / 2, o), [[P(t["a0"], o), P(t["a1"], o)]]
        if "o0" in t or k in ("covers", "pits"):
            a0, a1, o0, o1 = (t.get("a0", t.get("a")), t.get("a1", t.get("a")), t["o0"], t["o1"]) if "o0" in t else (t["a"] - t["l"] / 2, t["a"] + t["l"] / 2, t["o"] - t["w"] / 2, t["o"] + t["w"] / 2)
            return P((a0 + a1) / 2, (o0 + o1) / 2), [[P(*q) for q in ((a0, o0), (a1, o0), (a1, o1), (a0, o1), (a0, o0))]]
        a, o = t.get("a", (t.get("a0", 0) + t.get("a1", 0)) / 2), t.get("o", 0)
        if k == "signs":
            return P(a, o, t["y"]), [[P(a, o), P(a, o, t["y"])]]
        return P(a, o, HIGH.get(k, 0)), [[P(a, o), P(a, o, min(t.get("h") or 1, 9 if k == "lamps" else 5))]]

    if newer:
        from newest import hosts, spot
        from pipeline.street.check import edge
        host, plain, named = hosts(D), shape, {Path(c.name).stem: c for c in C}

        def shape(k, t):
            if k == "boards":
                a0, a1, o, s = host[id(t)]
                a0, a1, o, y0, y1 = t.get("a0", a0), t.get("a1", a1), o + (t.get("out") or 0) * s, t.get("y0") or 2.5, t.get("y1") or 4
                return P((a0 + a1) / 2, o, (y0 + y1) / 2), [[P(*q) for q in ((a0, o, y0), (a1, o, y0), (a1, o, y1), (a0, o, y1), (a0, o, y0))]]
            if k == "kerbs":
                return P((t["a0"] + t["a1"]) / 2, t["left"]), [[P(t["a0"], t[s]), P(t["a1"], t[s])] for s in ("left", "right")]
            if k in ("tactile", "cables"):
                L = [P(*q) for q in t["line"]]
                return P(*spot(D, k, t, edge)), [L]
            return plain(k, t) if k in KINDS else (P(*spot(D, k, t, edge)), [[P(*spot(D, k, t, edge)), P(*spot(D, k, t, edge)) + [0, 0, .5]]] if "o0" not in t else plain(k, t)[1])
        J = [(k, i, t) for k, V in dated.things(D).items() if not kinds or k in kinds for i, (t, _) in enumerate(V) if dated.behind(t)]
    else:
        J = [(k, i, t) for k in kinds or KINDS for i, t in enumerate(D.get(k) or []) if lacks(k, t)]
    Q = []
    for n in range(0, len(J), N):
        I = Image.new("RGB", (4 * S, 4 * S))
        for j, (k, i, t) in enumerate(J[n:n + N]):
            X, L = shape(k, t)
            flat = k in ("marks", "covers", "pits", "ramps", "paving", "bays")
            big = 1.6 if k == "signs" else max([math.dist(p, q) for l in L for p, q in zip(l, l[1:])] + [1.5])
            R = []
            for c in C:
                r = float(np.linalg.norm(c.C - X))
                if not 1.5 < r < 35 or not sees(c, X):
                    continue
                if not c.pano:  # (at the rim a wide lens folds back)
                    x, y, _ = c.px(X)
                    if float(c.ray(x, y) @ (X - c.C)) / r < .9999:
                        continue
                back = k == "signs" and t.get("deg") is not None and abs((math.degrees(math.atan2(c.C[0] - X[0], c.C[1] - X[1])) - t["deg"] + 180) % 360 - 180) > 75
                sharp = (c.w / (2 * math.pi) if c.pano else c.p[0]) / r * (abs(c.C[2] - X[2]) / r + .25 if flat else 1)
                R.append((sharp * (1 if c.light > 60 else .5) * (.001 if back else 1), c, r))  # (from behind all plates are grey; deg = compass direction of the face)
            R.sort(key=lambda q: -q[0])
            for _ in range(skip):  # (the looks shown before did not settle it: the next best ones, each photo well away from those)
                seen = [next((q for q in R if q[1].date == t.get("date")), None), next((q for q in R if q[1].date != t.get("date")), None)]
                R = [q for q in R if all(np.linalg.norm(q[1].C - v[1].C) > 1.5 for v in seen if v)]
            one = next((q for q in R if q[1].date == t.get("date")), None)
            two = next((q for q in R if q[1] is not (one and one[1]) and q[1].date != (one and one[1].date)), None) or next((q for q in R if q[1] is not (one and one[1])), None)
            if newer:  # (the photo the file goes by, or the best of its day; then exactly the newest)
                c = named.get(t["newest"]["photo"])
                two = c and (1, c, float(np.linalg.norm(c.C - X)))
                c = named.get(t.get("photo"))
                one = c and sees(c, X) and (1, c, float(np.linalg.norm(c.C - X))) or one or next((q for q in R if q[1].date != t["newest"]["date"]), None)
            q = dict(q=len(Q), kind=k, n=i, what={x: t[x] for x in ("t", "code", "text", "sp", "kind", "what", "h", "d", "no", "a", "o", "side", "a0", "a1", "storeys") if t.get(x) is not None}, looks=[])
            for m, z in enumerate((one, two)):
                x0, y0 = (j % 2 * 2 + m) * S, j // 2 * S
                if z:
                    fov = min(100, max(16, 2 * math.degrees(math.atan(big * (.75 if flat else .9) / z[2])) + 14))
                    im, to = view(z[1], X, fov, S, S)
                    g = ImageDraw.Draw(im)
                    for l in L:
                        x, y, ok = to(np.array(l))
                        for a, b in zip(range(len(l)), range(1, len(l))):
                            if ok[a] and ok[b]:
                                g.line([(float(x[a]), float(y[a])), (float(x[b]), float(y[b]))], fill=(255, 40, 40), width=1)
                    q["looks"].append([Path(z[1].name).stem, z[1].date, [round(float(v), 3) for v in X], round(fov, 2)] + (["back"] if z[0] < .05 and k == "signs" else []))
                else:
                    im, g = Image.new("RGB", (S, S), "grey"), None
                    q["looks"].append(None)
                ImageDraw.Draw(im).text((4, 4), f"{len(Q)}{'ab'[m]} " + (z[1].date if z else "no photo"), fill=(255, 255, 0), font=F(20), stroke_width=2, stroke_fill="black")
                if m == 0:
                    ImageDraw.Draw(im).text((4, S - 24), unicodedata.normalize("NFD", " ".join(str(q["what"].get(x, "")) for x in ("code", "t", "sp", "kind", "text")).replace("Đ", "D").replace("đ", "d")).encode("ascii", "ignore").decode()[:44], fill="white", font=F(16), stroke_width=2, stroke_fill="black")
                I.paste(im, (x0, y0))
            Q.append(q)
        I.save(out / f"sheet_{n // N:02}.jpg", quality=88)
    json.dump(Q, open(out / "questions.json", "w"), ensure_ascii=False, indent=1)
    if newer and Path("joint/sorted.json").exists():
        same = {(r["kind"], r["n"]) for r in json.load(open("joint/sorted.json")) if r["sort"] == "same"}
        T = dated.things(D)
        A = [dict(q=q["q"], conf=T[q["kind"]][q["n"]][0].get("conf") or .8, look=2) for q in Q if (q["kind"], q["n"]) in same and q["looks"][1]]
        json.dump(A, open(out / "answers.json", "w"), indent=0)
        print(len(A), "of them answered by the machine: only glance over those for something new")
    print(len(Q), "things,", math.ceil(len(J) / N), "sheets;", sum(not any(q["looks"]) for q in Q), "that no placed photo shows")


def put(D, Q, A):
    """-> number judged, number left open"""
    n, gone, T = 0, [], dated.things({"fronts": [], **D})
    for q, a in ((Q[a["q"]], a) for a in A):
        if a.get("shape"):
            D.setdefault("changes", []).append({**a["shape"], "day": q["looks"][1][1], "photo": q["looks"][1][0], "waiting": True})
            n += 1
            continue
        if a.get("gone") or a.get("left"):
            t, V = T[q["kind"]][q["n"]]
            if a.get("left"):
                D.setdefault("gone", []).append(dated.left(q["kind"], t, q["looks"][1][1], photo=q["looks"][1][0]))
            if V is None:  # (a shop's own board: the shop stays)
                for s in (s for f in D["fronts"] for s in f.get("shops") or []):
                    for w in ("sign", "blade"):
                        if s.get(w) is t:
                            s[w] = None
                n += 1
                continue
            gone.append((V, t))
            n += 1
            continue
        t, l = T[q["kind"]][q["n"]][0], q["looks"][(a.get("look") or 1) - 1]
        if a.get("older"):
            t["older"] = {"why": a["older"], "to": q["looks"][1][1]}
            n += 1
            continue
        if a.get("conf") is None or not l:
            t["judged"] = False
            continue
        t.pop("judged", None)
        if t.pop("waiting", None):  # (a plain block that waited for a photo: this is it)
            t.update(src="read", seen="photo")
        t.update(a.get("set") or {}, **({"src": "read"} if t.get("src") == "auto" else {}))
        if a.get("changed"):
            t.pop("sized", None)
        elif t.get("photo") and t["photo"] != l[0] and str(t.get("date")) < l[1]:  # (its size was taken from the older photo, that it still stands so is seen on the newer)
            t.setdefault("sized", {"photo": t["photo"], "date": t["date"]})
        t.update(conf=a["conf"], photo=l[0], date=l[1], **({"err": a["err"]} if a.get("err") else {}))
        if a.get("note") and a["conf"] < .6:
            t["doubt"] = a["note"][:200]
        n += 1
    for V, t in gone:
        V[:] = [x for x in V if x is not t]
    return n, len(Q) - n


def move(D, Q, A):
    sys.path.append(str(Path(__file__).resolve().parent))
    import numpy as np
    from geo import ao
    from flat import allcams
    from gameframe import put as game
    from surface import ground_z
    C = {Path(c.name).stem: c for c in allcams(True)}

    def ray(q, l, x, y):
        name, _, X, fov = Q[q]["looks"][l - 1][:4]
        c = C[name].C
        z = np.array(X) - c
        z /= np.linalg.norm(z)
        e = np.cross(z, [0, 0, 1])
        e /= np.linalg.norm(e)
        d = (x - S / 2) * e + (y - S / 2) * np.cross(z, e) + S / 2 / math.tan(math.radians(fov) / 2) * z
        return c, d / np.linalg.norm(d)

    def ground(q, l, x, y):
        c, d = ray(q, l, x, y)
        z = Q[q]["looks"][l - 1][2][2]
        for _ in range(8):
            w = c + d * (z - c[2]) / d[2]
            z = float(ground_z(*ao(w[0], w[1]))[0])
        return np.array(game(w[0], w[1]))

    G = {}
    for a in A:
        if not any(a.get(k) for k in ("rays", "shift", "outline", "at", "like")):
            continue
        t = D[Q[a["q"]]["kind"]][Q[a["q"]]["n"]]
        if a.get("outline"):
            l, *c = a["outline"]
            P = np.sort([ground(a["q"], l, *c[i:i + 2]) for i in (0, 2, 4, 6)], 0)
            (a0, o0), (a1, o1) = P[:2].mean(0), P[2:].mean(0)
            new = dict(a0=a0, a1=a1, o0=o0, o1=o1) if "o0" in t else dict(a=(a0 + a1) / 2, o=(o0 + o1) / 2, l=a1 - a0, w=o1 - o0)
        elif a.get("shift") or a.get("like") is not None:
            if a.get("shift"):
                l, x, y, x2, y2 = a["shift"]
                G[a["q"]] = ground(a["q"], l, x2, y2) - ground(a["q"], l, x, y)
            g = G[a.get("like", a["q"])]
            new = {k: t[k] + g["ao".index(k[0])] for k in ("a", "o", "a0", "a1", "o0", "o1") if k in t}
        elif a.get("at"):
            new = dict(zip("ao", ground(*a["at"])))
        else:
            continue
        new = {k: round(float(v), 2) for k, v in new.items()}
        print(a["q"], Q[a["q"]]["kind"], {k: t[k] for k in new}, "->", new)
        t.update(new)
    for a in A:
        if not a.get("rays"):
            continue
        t, B, N_ = D[Q[a["q"]]["kind"]][Q[a["q"]]["n"]], [], []
        for q, l, x, y in a["rays"]:
            c, d = ray(q, l, x, y)
            B.append(c)
            N_.append(d)
        B, N_ = np.array(B), np.array(N_)
        M = np.eye(3) - N_[:, :, None] * N_[:, None, :]
        p = np.linalg.solve(M.sum(0), np.einsum("nij,nj->i", M, B))
        miss = float(np.linalg.norm(np.cross(p - B, N_), axis=1).max())
        open_ = max(math.degrees(math.acos(min(1, abs(float(u @ v))))) for u in N_ for v in N_)
        s, o = game(p[0], p[1])
        h = float(p[2] - ground_z(*ao(p[0], p[1]))[0])
        far = math.dist((s, o), (t.get("a", 0), t.get("o", 0)))
        good = "a" in t and miss < .4 and open_ > 10
        print(a["q"], Q[a["q"]]["what"].get("code") or Q[a["q"]]["kind"], f"from {t.get('a')}, {t.get('o')} to {s:.2f}, {o:.2f} ({far:.2f} m), {h:.2f} m up; rays miss by {miss:.2f} m, open {open_:.0f} degrees", "" if good else "NOT MOVED")
        if good:
            t.update(a=round(float(s), 2), o=round(float(o), 2), err=round(max(.1, miss), 2))
            if "y" in t and a.get("y") is not False:
                t["y"] = round(h, 2)


if __name__ == "__main__":
    cmd, *a = sys.argv[1:] or [""]
    if cmd == "ask" and len(a) > 1:
        ask(a[0], a[1], [x for x in a[2:] if not x.isdigit() and x != "--newer"], sum(int(x) for x in a[2:] if x.isdigit()), "--newer" in a)
    elif cmd == "move" and len(a) == 2:
        D = json.load(open(a[0]))
        move(D, *(json.load(open(Path(a[1]) / f"{x}.json")) for x in ("questions", "answers")))
        json.dump(D, open(a[0], "w"), ensure_ascii=False, indent=1)
    elif cmd == "put" and len(a) == 2:
        D = json.load(open(a[0]))
        print("%d judged, %d open" % put(D, *(json.load(open(Path(a[1]) / f"{x}.json")) for x in ("questions", "answers"))))
        json.dump(D, open(a[0], "w"), ensure_ascii=False, indent=1)
    else:
        sys.exit(__doc__)
