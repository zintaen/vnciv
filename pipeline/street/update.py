"""street update AREA STREET [--no-net] : brings a built street to the newest state, only what changed. Type it again after every step it asks for; it goes on where it stopped (update.json in the work folder).
  1 looks what is new (street news), fetches the new photos and places them   2 lays every thing beside its newest photo: what is the same only gets the later day
  3 the rest: sheets for a person (judge/), answers.json   4 puts the answers in, empties what changed and has no newer photo, writes the data file.
  --map-seen : the changes of the map that step 1 lists were looked at and need no `street change`
street change AREA STREET A0 A1 left|right|both DAY work|osm|photo ID "WHAT" : a stretch that is another one since DAY (widened, cleared, rebuilt), known from a work (works.json), the map (way/123)
  or a photo. For a widening DAY is the day the clearance began; its opening is a second change.
street update AREA STREET --stretch N : measures change N (0, 1 ...) again from the photos since its day and puts that stretch into the street"""
import datetime as dt
import json
import math
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request

from . import dated, news, rules, works
from .machine import KEY, WORK
from .measure.metres import scale

ROUND = 8  # m: a stretch can be measured again when it has a round photo of after the change this often
MOST = 150  # new photos taken in at once, newest first


def pick(L, D):
    """Of the new photos those worth fetching: near the street, one per day, 3 m and direction; the newest first"""
    ao, K = news.flat(D), {}
    for p in sorted(L, key=lambda p: (p["day"], bool(p["pano"])), reverse=True):
        a, o, r = ao(p["lon"], p["lat"])
        if r <= (14 if p["pano"] else 25):
            K.setdefault((p["day"], bool(p["pano"]), round(a / 3), round((p.get("compass") or 0) / 90) % 4), dict(p, a=round(a, 1), o=round(o, 1)))
    return list(K.values())[:MOST]


def fetch(P, d):
    """-> the photos as measure/add_photos.py wants them; a photo that cannot be had is left out"""
    R, tok = [], KEY.read_text().strip() if KEY.exists() else ""
    (d / "photos").mkdir(exist_ok=True)
    for p in P:
        f = d / "photos" / f"{p['id']}.jpg"
        if p["id"].startswith("karta-"):
            url, m = p["url"], dict(sequence=p["seq"], captured_at=p["day"])
        else:
            m = news.get(f"https://graph.mapillary.com/{p['id']}?fields=thumb_original_url,camera_parameters,camera_type,sequence,captured_at", head={"Authorization": "OAuth " + tok})
            url = m.get("thumb_original_url")
        if not f.exists():
            u = urllib.parse.urlsplit(url or "")
            if u.scheme != "https" or not re.search(r"(^|\.)(fbcdn\.net|kartaview\.org|openstreetcam\.org)$", u.hostname or ""):
                continue
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "generic-client/1.0"}), timeout=90) as r:
                    f.write_bytes(r.read())
            except OSError as x:
                print("  not fetched:", p["id"], type(x).__name__)
                continue
        c = m.get("camera_parameters") or []
        R.append(dict(id=p["id"], file=str(f), date=p["day"], seq=str(m["sequence"]), t=m["captured_at"], a=p["a"], o=p["o"], pano=bool(p["pano"]), **({"focal": c[0]} if c and not p["pano"] else {})))
    return R


def houses(D, c, E):
    """The map's houses of today in a changed stretch as plain fronts: their edge nearest to the street; E: elements of OpenStreetMap"""
    ao, R = news.flat(D), []
    top = sorted(f["top"] for f in D["fronts"] if isinstance(f.get("top"), (int, float))) or [4]
    for e in E:
        if "building" not in (e.get("tags") or {}) or not e.get("geometry"):
            continue
        P = [ao(g["lon"], g["lat"]) for g in e["geometry"]]
        side = "left" if sum(p[1] for p in P) > 0 else "right"
        o = min((abs(p[1]) for p in P))
        N = [p for p in P if abs(p[1]) < o + 2]
        a0, a1 = max(min(p[0] for p in N), c["a0"]), min(max(p[0] for p in N), c["a1"])
        if o > 30 or a1 - a0 < 2 or c.get("side") not in (None, side):
            continue
        n = re.match(r"\d{1,2}", e["tags"].get("building:levels", ""))
        n = int(n.group()) if n else None
        R.append(dict(side=side, a0=round(a0, 2), a1=round(a1, 2), o=round(o if side == "left" else -o, 2), top=round(n * 3.3, 1) if n else top[len(top) // 2], storeys=n or max(1, round(top[len(top) // 2] / 3.5)), src="inferred", seen="inferred", newest=None,
                      waiting={"since": c["day"], "osm": f"{e['type']}/{e['id']}"}))
    R.sort(key=lambda f: (f["side"], f["a0"]))
    return [f for i, f in enumerate(R) if not i or R[i - 1]["side"] != f["side"] or f["a0"] >= R[i - 1]["a1"] - .5]


def settle(D, E=()):
    """What stands in a changed stretch and is known only from before goes out (`gone`: since when, on which evidence); where the map has a house changed since
    then, a plain one takes its place and waits for a photo. What a newer photo should show stays until somebody has looked. -> number taken out"""
    n = 0
    for c in D.get("changes") or []:
        I = [(k, t) for k, V in dated.things(D).items() if k != "boards" for t, _ in V if dated.within(D, c, k, t)]
        if c.get("waiting") and any(str(t.get("date") or "") >= c["day"] for _, t in I) and not any(t.get("waiting") or dated.early(D, c, t, dated.photo_days(D)) for _, t in I):
            del c["waiting"]  # (everything there was seen after the change)
            continue
        w = {k: c[k] for k in ("work", "osm", "photo") if c.get(k)}
        T = dated.things(D)
        P = dated.photo_days(D)
        T.pop("boards")
        T["life"] = [(t, D["life"]) for t in D.get("life") or []]
        for k, V in T.items():
            for t, L in V:
                if L is None or t.get("waiting") or not dated.within(D, c, k, t) or not (dated.early(D, c, t, P) or dated.guessed(t) and k not in ("life", "kerbs") and not t.get("line")):
                    continue
                N = t.get("newest")
                if N and N["date"] >= c["day"] and dated.behind(t):
                    continue
                c["waiting"] = True
                if k != "fronts" and (k == "kerbs" or t.get("line")):  # (what runs through the stretch stays as a guess: nobody has seen it since)
                    g = {x: v for x, v in t.items() if x not in ("photo", "date", "sized", "photos", "conf")}
                    g.update(src="inferred", older={"why": "before the change", "to": str(dt.date.fromisoformat(c["day"]) - dt.timedelta(1))})
                    L[:] = [x for x in L if x is not t] + ([dict(t, a0=a, a1=b) for a, b in ((t["a0"], c["a0"]), (c["a1"], t["a1"])) if b - a > .5] + [dict(g, a0=max(t["a0"], c["a0"]), a1=min(t["a1"], c["a1"]))] if k == "kerbs" else [g])
                    L.sort(key=lambda x: dated.span(x)[0])
                    continue
                L[:] = [x for x in L if x is not t]
                if k != "life":
                    D.setdefault("gone", []).append(dated.left(k, t, c["day"], **w))
                n += 1
        if c.get("waiting"):
            have = [f for f in D["fronts"] if dated.within(D, c, "fronts", f)]
            D["fronts"] += [f for f in houses(D, c, E) if not any(g["side"] == f["side"] and min(g["a1"], f["a1"]) - max(g["a0"], f["a0"]) > .5 for g in have)]
            D["fronts"].sort(key=lambda f: (f["side"], f["a0"]))
    return n


def recount(D, before):
    """The table of counts goes along with what went out and came in; what two readers counted stays as they counted it."""
    for k, n in counts(D).items():
        r = (D.get("complete") or {}).get(k)
        if r and "final" in r and n != before[k]:
            r["final"] += n - before[k]
            r["note"] = (str(r.get("note") or "") + f"; {n - before[k]:+d} by street update {dt.date.today()}").strip("; ")[-300:]


def counts(D):
    from .check import pick as listed
    return {k: sum(not (isinstance(x, dict) and x.get("waiting")) for p in r["in"] for x in listed(D, p)) for k, r in dated.KINDS.items()}


def splice(D, N, c):
    """The stretch of change c out of N, measured again along a0 to a1 only (its own metres begin at a0), into the street D"""
    s = c["a0"]

    def go(v):
        if isinstance(v, list):
            return [go(x) for x in v]
        if isinstance(v, dict):
            return {k: [[q[0] + s, *q[1:]] for q in x] if k == "line" else x + s if k in ("a", "a0", "a1") and isinstance(x, (int, float)) else go(x) for k, x in v.items()}
        return v
    T = dated.things(D)
    T.pop("boards")
    for k, V in T.items():
        cut = [t for t, _ in V if dated.within(D, c, k, t)]
        new = [t for t in go(N.get(k) or []) if dated.within(D, c, k, t)]
        if k == "kerbs":  # (one that runs on past the stretch ends where it begins, and goes on after it)
            for t in cut:
                new += [dict(t, a0=a, a1=b) for a, b in ((t["a0"], c["a0"]), (c["a1"], t["a1"])) if b - a > .5]
        if cut or new:
            D[k] = sorted([t for t, _ in V if not any(t is x for x in cut)] + new, key=lambda t: (dated.span(t) or (0,))[0])
    c.pop("waiting", None)
    return D


def save(d, D):
    (d / "street.json.new").write_text(json.dumps(D, ensure_ascii=False, indent=1))
    os.replace(d / "street.json.new", d / "street.json")


DERIVED = ("id", "rules", "frame", "colours", "asof", "stretches", "looked", "auto", "relief")  # made by ship, or never shipped


def catch_up(d, f):
    """The data file may have been put right since the work folder was last used (codes, on another computer): the file goes first, what only the folder knew is kept beside."""
    if not f.exists():
        return
    W, F = json.loads((d / "street.json").read_text()), json.loads(f.read_text())
    if len({dated.seal(json.dumps({k: v for k, v in D.items() if k not in (*DERIVED, "changes")})) for D in (W, F)}) == 1:
        return
    (d / "before").mkdir(exist_ok=True)
    save(d / "before", W)
    save(d, {**{k: W[k] for k in ("auto", "relief") if k in W}, **{k: v for k, v in F.items() if k not in DERIVED or k == "looked"},
             "changes": (C := F.get("changes") or []) + [c for c in W.get("changes") or [] if c not in C]})  # (`street change` just now)
    print(f"the data file {f.name} is not what the work folder holds: going on from the data file; the folder's own is in {d}/before/street.json")


def place(a, ask=2):
    from . import work
    cid, s, d, f = work.files(["", *a[:ask]]) if len(a) >= ask else (None,) * 4
    if d and not (d / "street.json").exists():
        raise SystemExit(f"{d}/street.json is not on this computer: python3 -m pipeline street measure {cid} {s}")
    return cid, s, d, f


def change(a):
    if len(a) != 9 or a[4] not in ("left", "right", "both") or not dated.DAY.fullmatch(a[5]) or a[6] not in ("work", "osm", "photo"):
        print(__doc__)
        return 2
    cid, s, d, f = place(a)
    from .check import OSM, PHOTO
    if not {"work": lambda x: x in {w["id"] for w in works.load()}, "osm": OSM.fullmatch, "photo": PHOTO.fullmatch}[a[6]](a[7]):
        print(f"{a[7]} is no {a[6]} that can be looked up")
        return 2
    if not (d / "update.json").exists():
        catch_up(d, f)
    D = json.loads((d / "street.json").read_text())
    c = {"a0": float(a[2]), "a1": float(a[3]), **({} if a[4] == "both" else {"side": a[4]}), "day": a[5], a[6]: a[7], "what": a[8][:200], "waiting": True}
    if not 0 <= c["a0"] < c["a1"] <= D["length"] + 5:
        print(f"the street runs from 0 to {D['length']} m")
        return 2
    D.setdefault("changes", []).append(c)
    save(d, D)
    print(f"entered; now: python3 -m pipeline street update {cid} {s}")
    return 0


def known(d):
    """ids of all photos somebody has seen listed for this street"""
    R = set()
    for n in ("street_meta.json", "more.json"):
        if (d / n).exists():
            R |= {str(p["id"]) for p in json.loads((d / n).read_text())}
    return R


def update(a):
    from . import work
    if len([x for x in a if not x.startswith("-") and not x.isdigit()]) != 2:
        print(__doc__)
        return 2
    cid, s, d, f = place(a)
    if "--stretch" in a:
        return stretch(cid, s, d, int(a[a.index("--stretch") + 1]))
    u = d / "update.json"
    U = json.loads(u.read_text()) if u.exists() else {}
    if not U:
        catch_up(d, f)
    keep = lambda **k: (U.update(k), u.write_text(json.dumps(U, ensure_ascii=False, indent=1)))
    D = json.loads((d / "street.json").read_text())
    if "looked" not in D and f.exists():
        D["looked"] = json.loads(f.read_text()).get("looked") or {k: str(dt.date.fromtimestamp((d / n).stat().st_mtime)) for k, n in (("photos", "street_meta.json"), ("osm", "o.json"))}
        save(d, D)
    again = f"then again: python3 -m pipeline street update {cid} {s}"
    if "listed" not in U:
        today, since, R, L = str(dt.date.today()), D["looked"], news.big(D), []
        if "--no-net" not in a:
            for name, g in (("Mapillary", news.mapillary), ("KartaView", news.kartaview)):
                if name == "Mapillary" and not KEY.exists():
                    raise SystemExit("the Mapillary key is missing: python3 -m pipeline street setup --key")
                L += g(D, "2023-01-01" if name == "Mapillary" else since["photos"])  # (all of them: a photo taken long ago may have come since)
            old, now = news.osm(D, since["osm"])
            (d / "map_now.json").write_text(json.dumps(now))
            R += news.changes(D, old, now)
        ids = known(d)
        L = pick([p for p in L if p["id"] not in ids], D)
        for w, day, a0, a1, side in works.lacking(D):
            D.setdefault("changes", []).append({"a0": a0, "a1": a1, **({"side": side} if side else {}), **({"kinds": w["kinds"]} if w.get("kinds") else {}), "day": day, "work": w["id"], "what": w["what"][:200], "waiting": True})
        save(d, D)
        keep(listed=today, counts=counts(D), photos=L, rows=[r for r in R if r["what"] not in ("photo", "planned")])
        print(f"{len(L)} new photos to take in, {len(U['rows'])} changes of the map or by works")
    if "placed" not in U:
        if U["photos"]:
            m = d / "more.json"
            A = json.loads(m.read_text()) if m.exists() else []
            A += fetch(U["photos"], d)
            m.write_text(json.dumps(A))
            if work.run("add_photos.py", d, "more.json", more=("pycolmap",)):  # (it writes its whole list anew, so the list holds the earlier ones too)
                return 1
        keep(placed=len(U["photos"]))
    M = [r for r in U["rows"] if r.get("osm") and r["osm"] not in {c.get("osm") for c in D.get("changes") or []}]
    if M and "--map-seen" not in a and not U.get("map_seen"):
        for r in M:
            print(f"  {r['a0']} to {r['a1']} m {r.get('side', '')}: {r['text']} ({r['osm']})")
        print(f"Has the street really changed there, since when? python3 -m pipeline street change {cid} {s} A0 A1 left|right|both DAY osm {M[0]['osm']} \"what\"; none (more) of them: street update {cid} {s} --map-seen")
        return 3
    keep(map_seen=True)
    if "asked" not in U:
        if work.run("newest.py", d, "mark", "street.json"):
            return 1
        S, D = [], json.loads((d / "street.json").read_text())
        if any(dated.behind(t) for V in dated.things(D).values() for t, _ in V):
            if work.run("compare.py", d, "street.json"):
                return 1
            S = json.loads((d / "joint/sorted.json").read_text())
        keep(asked=len(S), same=sum(r["sort"] == "same" for r in S))
        (d / "judge/answers.json").unlink(missing_ok=True)
        if S and work.run("judge.py", d, "ask", "street.json", "judge", "--newer"):
            return 1
        D = json.loads((d / "street.json").read_text())
    if "put" not in U and any(dated.behind(t) for V in dated.things(D).values() for t, _ in V):
        Q, A = (json.loads((d / "judge" / n).read_text()) if (d / "judge" / n).exists() else [] for n in ("questions.json", "answers.json"))
        open_ = sorted({q["q"] for q in Q} - {x["q"] for x in A})
        if open_:
            print(f"{len(Q)} things on {math.ceil(len(Q) / 8)} sheets in {d}/judge, {len(open_)} without an answer (questions {', '.join(map(str, open_[:20]))}{' ...' if len(open_) > 20 else ''}).\nRight is the newest photo. Add your answers to judge/answers.json (words: head of pipeline/street/measure/judge.py), {again}")
            return 3
        if work.run("judge.py", d, "move", "street.json", "judge") or work.run("judge.py", d, "put", "street.json", "judge"):
            return 1
        (d / "judge/answers.json").rename(d / "judge/answers.done.json")
        keep(put=len(A))
        if work.run("newest.py", d, "mark", "street.json"):
            return 1
        D = json.loads((d / "street.json").read_text())
    now = d / "map_now.json"
    n = settle(D, [e for e in json.loads(now.read_text()) if f"{e['type']}/{e['id']}" in {r.get("osm") for r in U["rows"]}] if now.exists() else [])
    recount(D, U["counts"])
    D["looked"] = {k: U["listed"] for k in ("photos", "osm")}
    save(d, D)
    if f.exists() and not (n or U["photos"] or U["rows"] or U.get("asked")):  # (nothing new: colours are not read again, only the day of the look moves)
        F = {**json.loads(f.read_text()), "looked": D["looked"], "rules": rules.version()}
        f.write_text(json.dumps(F, ensure_ascii=False, separators=(",", ":")) + "\n")
    else:
        work.ship(cid, s, d)
    for i, c in enumerate(D.get("changes") or []):
        if c.get("waiting"):
            print(f"  change {i}, {c['a0']:.0f} to {c['a1']:.0f} m, since {c['day']}: waits for photos. {'Round photos enough now: street update ' + cid + ' ' + s + f' --stretch {i}' if enough(D, c, d) else 'Too few round photos since then to measure it again.'}")
    print(f"{s}: {U.get('same', 0)} of {U.get('asked', 0)} things unchanged by machine, {U.get('asked', 0) - U.get('same', 0) if U.get('put') else 0} by eye, {n} taken out; looked at up to {U['listed']}. Now: street check {cid}")
    u.rename(d / "update.done.json")
    return 0


def enough(D, c, d):
    """Do the placed round photos since the change stand every ROUND m along it?"""
    C = [p for n in ("cams.json", "cams_new.json") if (d / "joint" / n).exists() for p in json.loads((d / "joint" / n).read_text())]
    A = sorted(p["a"] for p in C if p.get("pano") and p["date"] >= c["day"] and p.get("a") is not None and c["a0"] - ROUND < p["a"] < c["a1"] + ROUND)
    return bool(A) and max(q - p for p, q in zip([c["a0"] - ROUND, *A], [*A, c["a1"] + ROUND])) <= 2 * ROUND


def stretch(cid, s, d, i):
    from . import work
    from .check import lonlat
    D = json.loads((d / "street.json").read_text())
    c = D["changes"][i]
    e = WORK / cid / f"{s}--{i}"
    (e / "joint").mkdir(parents=True, exist_ok=True)
    if not (e / "cfg.json").exists():
        ao = news.flat(D)
        L = [lonlat(D, c["a0"], 0), *(p for p in map(tuple, D["axis"]) if c["a0"] < ao(*p)[0] < c["a1"]), lonlat(D, c["a1"], 0)]
        kx, ky = scale(L[0][1])
        X, Y = zip(*L)
        (e / "cfg.json").write_text(json.dumps(dict(name=D["name"], line=[list(p) for p in L], box=[min(X) - 160 / kx, min(Y) - 160 / ky, max(X) + 160 / kx, max(Y) + 160 / ky], since=c["day"][:7], since_flat=c["day"][:7], thin=6), ensure_ascii=False))
    if subprocess.run([sys.executable, str(work.STEPS / "street.py"), "--dir", str(e)], env=work.env(e)).returncode:
        return 1
    n = counts(D)
    recount(splice(D, json.loads((e / "street.json").read_text()), c), n)
    save(d, D)
    work.ship(cid, s, d)
    print(f"{c['a0']:.0f} to {c['a1']:.0f} m measured again. Read what the machine could not ({e}/doubtful.json), then: street update {cid} {s}")
    return 0
