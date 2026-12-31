"""Where the person gets stuck in HQ, and what is proposed about it (HQ 281, the owner's choice: no limit on the number of proposals).
signs.jsonl in HQ's folder, one line a sign: {at, k, what, n}. It stays on this computer, in no commit, and nothing is sent. The page writes what
it sees itself (KINDS), an agent what the person says ("where is", "why not yet", "do I have to refresh"): `hq sign "words"`. Never what is
typed and not sent; a search is the one exception, its words are noted when it finds nothing. Older than 30 days: dropped. Switched off in the
page's help: nothing is written and what was written is deleted.
Once a day START shows them grouped (groups()); the agent mends a plain fault and says so, and asks about everything else with the usual card."""
import hashlib
import json
import re
import time
import unicodedata

from .review import clean, home

KINDS = {"search": "searched and found nothing", "press": "pressed the same thing again and again", "refused": "HQ refused or failed", "error": "an error of the page", "bounce": "opened and closed again at once",
         "back": "went back and forth between two entries", "said": "said it to an agent", "unseen": "finished, not looked at for days", "hidden": "attached for a day and more, not shown as finished"}
PAGE = {"search", "press", "refused", "error", "bounce", "back"}
DAYS, MOST = 30, 5000
ASK = ("Làm", "Để sau", "Không")


def _file():
    return home() / "signs.jsonl"


def on(B):
    return B.get("signs") is not False


def read(now=None):
    """those of the last 30 days; the older ones leave the file"""
    try:
        L = _file().read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    S = []
    for l in L:
        try:
            s = json.loads(l)
            if s["at"] > (now or time.time()) - DAYS * 86400 and s["k"] in KINDS:
                S.append(s)
        except (ValueError, LookupError, TypeError):
            pass  # (a line cut off by a crash)
    S = S[-MOST:]
    if len(S) < len(L):
        f = _file().with_suffix(".part")
        f.write_text("".join(json.dumps(s, ensure_ascii=False) + "\n" for s in S), encoding="utf-8")
        f.replace(_file())
    return S


def add(B, k, what, n=0, page=False):
    """one sign (under the board's lock). page: from the page, which may name its own kinds only"""
    if k not in (PAGE if page else KINDS):
        raise ValueError("no such sign")
    if not on(B) or not (what := clean(what, 200)):
        return False
    with _file().open("a", encoding="utf-8") as f:
        f.write(json.dumps({"at": int(time.time()), "k": k, "what": what, "n": int(n or 0)}, ensure_ascii=False) + "\n")
    return True


def switch(B, to):
    B["signs"] = bool(to)
    if not to:
        _file().unlink(missing_ok=True)


def _same(k, what):
    """equal signs: the same words without marks, case, order and numbers (an entry's number counts where entries are the matter)"""
    t = unicodedata.normalize("NFD", what.lower().replace("đ", "d"))
    t = "".join(c for c in t if not unicodedata.combining(c))
    if k in ("refused", "error"):
        t = re.sub(r"\d+", "#", t)
    return k + " " + " ".join(sorted(re.findall(r"[\w#]+", t)))


def _board(B, now):
    """what the board itself shows: finished and not looked at for three days; attached for a day and shown nowhere as finished"""
    from .progress import fit
    for x in B["items"]:
        t = max([*(p for p in x.get("pics") or [] if isinstance(p, (int, float))), x.get("passed") or 0, 0]) or x.get("at_time", now)
        if x.get("options") and not x.get("answer") and x["state"] != "done" and now - x.get("at_time", now) > 2 * 86400:
            yield {"at": now, "k": "unseen", "what": f"question {x['n']}", "n": x["n"]}
        elif x.get("files") and not x.get("options") and fit(x) and x.get("passed") and B.get("seen", {}).get(str(x["n"]), 0) < x.get("rev", 0) and now - t > 3 * 86400:
            yield {"at": now, "k": "unseen", "what": f"results of {x['n']}", "n": x["n"]}
        elif x.get("files") and not x.get("options") and x["state"] == "doing" and now - t > 86400:
            yield {"at": now, "k": "hidden", "what": f"files of {x['n']}", "n": x["n"]}


def groups(B, shelf=(), now=None):
    """[{id, k, what, times, days, n}], the most frequent first. Left out: what was refused for good, and what is asked, put off or in work;
    what was done comes back only with a sign after it"""
    now, G = now or time.time(), {}
    if not on(B):
        return []
    said = {x["sign"]: x for L in (*(v["items"] for v in shelf), B["items"]) for x in L if x.get("sign")}
    for s in [*read(now), *_board(B, now)]:
        i = hashlib.sha1(_same(s["k"], s["what"]).encode()).hexdigest()[:8]
        x = said.get(i)
        if x and (x.get("answer") == ASK[2] or x["state"] != "done" or s["at"] <= x.get("at_time", 0)):
            continue
        g = G.setdefault(i, {"id": i, "k": s["k"], "what": s["what"], "n": s.get("n", 0), "times": 0, "days": set()})
        g["times"] += 1
        g["days"].add(int(s["at"] // 86400))
    return sorted(({**g, "days": len(g["days"])} for g in G.values()), key=lambda g: (-g["times"], g["id"]))


def told(B, shelf=()):
    """for START, once in 20 hours (under the board's lock); "" when there is nothing"""
    if time.time() - B.get("signs_at", 0) < 20 * 3600 or not (G := groups(B, shelf)):
        return ""
    B["signs_at"] = int(time.time())
    return ("WHERE THE PERSON GOT STUCK IN HQ (this computer's own notes; signs of one cause go into one proposal):\n  "
            + "\n  ".join(f"{g['id']}  {g['times']} times on {g['days']} days, {KINDS[g['k']]}: {json.dumps(g['what'], ensure_ascii=False)}" for g in G)
            + "\nA plain fault: mend it without asking and tell it in one line (`hq new FIX \"...\" --sign ID`, or `hq set N --sign ID` for an entry that is there). A change of use or layout is asked, each on its own card, all of them:\n"
            + '  python3 -m pipeline hq ask FEAT "what would change" --sign ID --context "where you got stuck, how often" --advice "..." --option "Làm|what it gives|what it costs" --option "Để sau|...|..." --option "Không|...|it is never asked again"\n'
            + ("From outside the project a \"Làm\" becomes a wish for the project: write its words out and give the person the form https://github.com/zintaen/vnciv/issues/new?template=feature_idea.yml ; they press Submit.\n" if B.get("level") == "outside" else "")
            + "In the person's language and in plain words; the ids and these lines are not for them.")
