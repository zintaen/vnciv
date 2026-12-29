"""python -m pipeline hq <new|take|set|step|leave|ask|note|checks|version|close|released|show|open|wait|say|watch>: HQ, this computer's page (docs/agents/RULES.md, "HQ")

new ROLE|TALK "title" [--msg ID] [--group G] [--state S] [--at K --of N] [--note T] [--warn T] [--pic FILE ...] [--video FILE] [--cap WORD ...] [--dir D] [--look] [--passed]   prints the number
                                     --cap: one word on each picture, in the same order: --pic a.jpg b.jpg --cap trước sau
                                     (all of them "trước": they only show the fault, and the page does not show them; `show NUMBER` names the files)
                                     --passed: a second viewer looked at the finished pictures and found nothing left to mend. Only then, and only once
                                     the entry is mended, merged or done, does the person see them under the new pictures; before that the page
                                     does not show them at all (`show NUMBER` names the files). New pictures, or the entry at work again, take it back
                                     TALK: a subject to talk about that is not work (a question, an idea, a link to judge); closed with `set N --state done --note "outcome"`,
                                     made a task with `set N --role FIX`. --msg: the person's message it began with; it stands in both threads,
                                     each with a line that leads to the other (later: `set N --msg ID`)
                                     --look: only something to look at, not counted as a task
set NUMBER [the same options]        a new picture or clip shows the entry again to somebody who had put it away
take NUMBER [--over]                 this session works on it now, in this folder; refused while another open session does, unless --over (the person said so)
step NUMBER "words" [--doing | --done | --blocked "on what" | --drop]     one step of an entry; the same words again change that step
                                     (--drop: it is not needed). A wish the
                                     person has about an entry becomes a step of it; another matter becomes an entry of its own
leave NUMBER                         nobody works on it any more
ask ROLE "title" --context T --option "name|gain|cost" (twice or more) --advice T     answered: set NUMBER --state done
note GROUP TEXT                      one line under the group's figures: time left and what it rests on; "" takes the line away
checks GROUP RUN                     the checks of a GitHub run as the group's figures; type it again to refresh
version [WORK [NEXT]]                the version in work and the one after it (without NEXT: one number higher). An entry without --group goes into the
                                     version in work once it is begun, into the next while it is not
close                                before the last tests of the version in work: what is not finished in it moves to the next, which is then the one in work
released VERSION                     it is online: its entries, line and checks leave the page (kept in released.json; `show NUMBER` still finds them)
show [NUMBER]                        what a number stands for; without one: all that is not finished
open                                 opens the page
wait [--for SECONDS]                 ends as soon as the person has written on the page to this session, and prints it. Run it in the background
                                     and start it again each time it ends; an agent without a background runs it when it has nothing to do
say NUMBER "text" [--alert]          answers there (0: not about one entry). --alert: a problem the person has to know now; it stands on top
                                     of the page until they have put it away

Sessions, whatever the agent: `python -m pipeline start` opens each one and starts `watch`, a small program that sees which agents run in
this repository's folders, whether they work or wait, when one is gone, and what was committed; it ends half an hour after the last
of them. `hook` is what .claude/settings.json calls: Claude Code says more exactly when it waits or asks.
ROLE: BUILD, FIX, FEAT. States: open, doing, mended (waits to be merged), merged (being checked), done, later.
Everything lies in data/interim/progress of the main checkout: one page for all worktrees, never committed or sent anywhere."""
import argparse
import contextlib
import fcntl
import json
import os
import re
import shutil
import subprocess
import sys
import time
import webbrowser
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
if __package__:
    from . import rights, talk
else:  # (as a script: the hooks and the watcher)
    import rights
    import talk
ROLES = "BUILD FIX FEAT".split()
CHECK = "success failure cancelled timed_out in_progress queued".split()
STATES = "open doing mended merged done later".split()


AGENTS = {"claude": "Claude Code", "codex": "Codex", "gemini": "Gemini", "cursor-agent": "Cursor", "opencode": "opencode", "aider": "aider", "goose": "goose", "amp": "Amp", "copilot": "Copilot"}


def processes():
    """{pid: (parent, when it began, its name, seconds of processor time)}"""
    R = {}
    for l in ps("-axo", "pid=,ppid=,lstart=,time=,comm="):
        m = re.match(r"\s*(\d+)\s+(\d+)\s+(\w+ +\w+ +\w+ +[\d:]+ +\d+)\s+([\d:.-]+)\s+(.*)", l)
        if m:
            t = sum(float(v) * 60 ** i for i, v in enumerate(reversed(m[4].replace("-", ":").split(":"))))
            R[int(m[1])] = (int(m[2]), m[3], m[5].rsplit("/", 1)[-1].lstrip("-"), t)
    if odd := [str(p) for p, x in R.items() if re.match(r"node|bun|python", x[2], re.I)]:  # an agent written in JavaScript or Python goes by what it runs
        for l in ps("-o", "pid=,args=", "-p", ",".join(odd)):
            p, *w = l.split()
            w = next((v for v in w[1:4] if v[0] != "-"), "")
            if a := next((a for a in AGENTS if re.search(rf"(^|/){a}(\.[cm]?js)?$|/(@openai/)?{a}(-cli|-code)?/(dist|bin|bundle|versions|index|cli)", w)), None):
                R[int(p)] = (*R[int(p)][:2], a, R[int(p)][3])
    return R


def ps(*a):
    try:
        return subprocess.run(["ps", *a], capture_output=True, text=True, env={**os.environ, "LC_ALL": "C"}).stdout.splitlines()
    except OSError:  # (some sandboxes forbid it)
        return []


def same(a, b):
    """do two beginnings mean the same program? A command in another time zone reads another hour, and Linux may be a second off"""
    try:
        d = abs(time.mktime(time.strptime(a)) - time.mktime(time.strptime(b))) % 900
        return min(d, 900 - d) <= 2
    except ValueError:
        return a == b or not a or not b


def me(P, sid=None):
    """(session, pid, name) of the agent this command came from; None when a person typed it"""
    told, claude, p = sid, int(os.environ.get("CLAUDE_PID") or 0), os.getpid()
    sid = sid or os.environ.get("CLAUDE_CODE_SESSION_ID")
    while p in P and P[p][2] not in AGENTS:
        p = P[p][0]
    if p not in P:
        p = claude
        if not sid or P and p not in P:
            return None
    elif not told and P[p][2] != "claude" and p != claude:
        sid = None  # another agent that a Claude session started: it only inherited the name
    name = "claude" if sid else P[p][2]
    return sid or f"{name}-{p}", p, name


def touch(B, P, who, state, role=None):
    """the session has done something just now"""
    if who:
        seen_as = f"{who[2]}-{who[1]}"  # the watcher may have met the program before it told its name
        if seen_as != who[0] and B["sessions"].pop(seen_as, None):
            for i in B["items"]:
                if i.get("session") == seen_as:
                    i["session"] = who[0]
            for m in B.get("talk", []):
                for k in ("to", "by"):
                    if m.get(k) == seen_as:
                        m[k] = who[0]
        x = B["sessions"].setdefault(who[0], {"since": int(time.time()), "tool": AGENTS[who[2]], "cwd": os.getcwd()})
        x.update(pid=who[1], born=P[who[1]][1] if who[1] in P else x.get("born", ""), state=state, seen=int(time.time()), **({"role": role} if role else {}))


def live(B, sid):
    return B["sessions"].get(sid, {}).get("state") in ("working", "waiting", "asks", "stuck")


def sweep(B, P):
    """a session whose program is gone without a goodbye was cut off"""
    now = time.time()
    if not P:
        return  # nobody can be seen: nobody is gone
    for sid, x in list(B["sessions"].items()):
        held = any(i.get("session") == sid and i["state"] == "doing" for i in B["items"])
        if live(B, sid) and (x["pid"] not in P or not same(P[x["pid"]][1], x["born"])):
            x["state"] = "cut" if held or x["state"] == "working" else "ended"
        if not live(B, sid) and not held and now - x["seen"] > 3 * 86400:
            del B["sessions"][sid]


def claim(B, x, who, over=False):
    """the entry belongs to this session, unless another open one holds it (over: the person said it shall move)"""
    h = x.get("session")
    if x["state"] == "doing" and h and live(B, h) and not over and (not who or h != who[0]):
        s = B["sessions"][h]
        raise SystemExit(f"{x['n']} is being worked on by another open session ({s['tool']} {h[:4]}, in {s['cwd']}). Choose another entry, or type `leave {x['n']}` there first; `take {x['n']} --over` only when the person says so.")
    if who:
        x["session"] = who[0]


def home():
    if os.environ.get("VNCIV_PROGRESS"):
        return Path(os.environ["VNCIV_PROGRESS"])
    r = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=HERE, capture_output=True, text=True)
    return (Path(r.stdout.strip()).parent if r.returncode == 0 else HERE.parent) / "data/interim/progress"


def read():
    """the board as it was last written; out of its twin data.js when the file is lost or damaged. Never an empty one in place of a damaged one"""
    bad = []
    for f in (home() / "board.json", home() / "data.js"):
        try:
            B = json.loads(f.read_text().removeprefix("window.BOARD="))
            if isinstance(B["items"], list) and B["next"]:
                return B
        except FileNotFoundError:
            continue
        except (ValueError, LookupError, TypeError):
            pass
        bad.append(str(f))
    if bad:
        raise SystemExit(f"HQ's board cannot be read, nothing was changed: {', '.join(bad)}. Tell the person.")
    return {"next": 1, "items": [], "notes": {}, "checks": {}}


@contextlib.contextmanager
def board():
    """the board, for one writer at a time; written back whole, with the page"""
    d = home()
    d.mkdir(parents=True, exist_ok=True)
    with open(d / "lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        B = read()
        B.setdefault("sessions", {})
        B["_ps"] = processes()
        sweep(B, B["_ps"])
        yield B
        del B["_ps"]
        B["at"] = int(time.time())
        text = json.dumps(B, ensure_ascii=False, indent=1)
        for name, t in (("board.json", text), ("data.js", "window.BOARD=" + text), ("index.html", (HERE / "progress.html").read_text())):
            with open(d / (name + ".new"), "w") as f:
                f.write(t)
                f.flush()
                os.fsync(f.fileno())  # (a power cut leaves the old one or the new one)
            os.replace(d / (name + ".new"), d / name)


def place(x, d=None):
    """the folder and branch the work lies in, for whoever takes it up after a cut"""
    sure, t = bool(d), git(d or os.getcwd(), "rev-parse", "--show-toplevel")
    if d and not t:
        raise SystemExit(f"--dir: {d} is no folder of a git repository")
    if d := t:
        x.update(dir=d, branch=git(d, "branch", "--show-current"), sure=sure)


def lies(B, x):
    """that folder, or None when nobody named it and it is only the separate folder the page runs from: commands are typed there for work that lies elsewhere"""
    d = x.get("dir")
    return None if d and not x.get("sure") and d == B.get("home") and Path(d, ".git").is_file() else d


def find(B, n):
    x = next((x for x in B["items"] if x["n"] == n), None)
    if not x:
        v = online(n)
        raise SystemExit(f"{n} went online with {v[0]} and is closed. A fault in it: `hq new FIX \"...\"`. What it was: `hq show {n}`" if v else f"no entry {n}")
    return x


def shelf():
    """what is online: [{version, at, note, checks, items}]"""
    f = home() / "released.json"
    return json.loads(f.read_text()) if f.exists() else []


def online(n):
    return next(((r["version"], x) for r in shelf() for x in r["items"] if x["n"] == n), None)


def after(v):
    """the number after it; the last figure only ever rises"""
    y, m, n = v.split(".")
    y, m = max((int(y), int(m)), time.localtime()[:2])
    return f"{y}.{m:02}.{int(n) + 1}"


def aboard(B, x, was=None):
    """the version an entry goes into when nobody named one (owner's rule: begun goes into the one in work, not begun into the next)"""
    V = B.get("versions")
    if not V or x["role"] == "TALK" or x.get("options") or x.get("look") or x.get("key"):
        return
    if x["group"] == x["role"]:
        x["group"] = V[x["state"] in ("open", "later")]
    elif was in ("open", "later") and x["state"] == "doing" and x["group"] == V[1]:
        x["group"] = V[0]
    elif was not in (None, "later") and x["state"] == "later" and x["group"] == V[0]:
        x["group"] = V[1]


def released(B, v):
    I = [x for x in B["items"] if x["group"] == v]
    if late := [x for x in I if x["state"] not in ("merged", "done")]:
        raise SystemExit(f"not online: {', '.join(str(x['n']) for x in late)} are in {v} and not finished. Move them (`hq close`, or `hq set NUMBER --group VERSION`) or finish them.")
    old = [g for g in {**B["notes"], **B["checks"]} if re.search(rf"(?<![\d.]){re.escape(v)}(?![\d.])", g)]
    if not I and not old:
        raise SystemExit(f"nothing on the page belongs to {v}")
    f = home() / "released.json"
    L = [*shelf(), {"version": v, "at": int(time.time()), "items": I, "notes": {g: B["notes"].pop(g) for g in old if g in B["notes"]}, "checks": {g: B["checks"].pop(g) for g in old if g in B["checks"]}}]
    f.with_suffix(".new").write_text(json.dumps(L, ensure_ascii=False, indent=1))
    os.replace(f.with_suffix(".new"), f)  # (first there, then off the page: a cut in between shows an entry twice, never not at all)
    B["items"] = [x for x in B["items"] if x["group"] != v]
    if B.get("versions", [""])[0] == v:
        B["versions"] = [B["versions"][1], after(B["versions"][1])]
    print(f"{v}: {len(I)} entries off the page")


def add(B, role, title, **kw):
    x = {"n": B["next"], "role": role, "group": role, "title": title, "state": "doing", "rev": 0}
    B["next"] += 1  # a number is never used twice
    B["items"].append(x)
    return put(x, **kw)


def put(x, pic=(), video=None, cap=None, passed=None, **kw):
    x.update({k: v for k, v in kw.items() if v is not None})
    if kw.get("state") not in (None, "open"):
        x.pop("left", None)  # words of a handover that is over
    x["at_time"] = int(time.time())
    new = [Path(p) for p in [*(pic or []), *([video] if video else [])]]
    for p in new:
        if not p.is_file():
            raise SystemExit(f"no such file: {p}")
        if not talk.KIND.get(p.suffix.lower(), "").startswith("video" if str(p) == str(video) else "image"):
            raise SystemExit(f"the page cannot show {p.name}: --pic takes jpg, png, webp, gif; --video mp4, webm, mov")
    if cap and len(cap) != len(new or x.get("files", [])):
        raise SystemExit("--cap: one word for each picture, in the same order")
    if new or cap:
        x["caps"] = cap or []
    if new:
        x["rev"] += 1
        d = home() / "files"
        d.mkdir(parents=True, exist_ok=True)
        x["files"], x["pics"] = [], [*x.get("pics", []), int(time.time())][-50:]
        for i, p in enumerate(new, 1):  # a copy: the scratch folder it came from goes
            name = f"{x['n']}-{x['rev']}-{i}{p.suffix.lower()}"
            shutil.copy2(p, d / name)
            x["files"].append(name)
    if (new or x["state"] in ("open", "doing")) and x.get("passed"):
        x["shown"] = x.pop("passed")  # (when the person last had it before them: their words since then are about that)
    if passed:
        if x["state"] not in ("mended", "merged", "done") or not x.get("files"):
            raise SystemExit("--passed: only finished work with a picture or clip can be passed")
        x["passed"] = x.get("passed") or int(time.time())
    return x


def step(x, words, state, on, drop=False):
    """a step of an entry; whether the entry is at work again follows from it, whether it is released does not"""
    words = words.strip()
    if not words:
        raise SystemExit("a step needs words")
    if on is not None and not on.strip():
        raise SystemExit("--blocked: on what?")
    L = x.setdefault("steps", [])
    s = next((s for s in L if s["t"].lower() == words.lower()), None)
    if drop:
        if not s:
            raise SystemExit(f"{x['n']} has no such step: {steps(x)}")
        L.remove(s)
        return put(x)
    if not s:
        L.append(s := {"t": words, "s": "todo"})
    if state:
        s.pop("on", None)
    s.update(s=state or s["s"], at=int(time.time()), **({"on": on} if on else {}))
    left = [s for s in L if s["s"] != "done"]
    return put(x, state="doing" if state == "doing" or state and x["state"] == "open" and x["role"] != "TALK" and not x.get("options") else "open" if left and x["state"] in ("mended", "merged", "done", "later") else None)


def steps(x):
    """in words, for an agent"""
    return "; ".join(f"{s['t']} [{s['s']}{' on: ' + s['on'] if s.get('on') else ''}]" for s in x.get("steps", []))


STEPS = {"claim": 3, "entry": 4, "measure": 5, "reread": 6, "place": 6, "check": 7, "submit": 8}


def street(cmd, a, code=None):
    """BUILD's own commands keep their area's row by themselves (pipeline/street/__init__.py). The words to stop with, when another open
    session is at work on the same area; a fault of the page itself never stops one of them."""
    area = next((w for w in a if w.count("-") == 2 and w.replace("-", "").isalnum()), None)
    if cmd not in STEPS or not area or (cmd in ("claim", "submit") and "--person-agreed" not in a):
        return None
    try:
        with board() as B:
            who = me(B["_ps"])
            x = next((x for x in B["items"] if x.get("key") == "street:" + area), None) or add(B, "BUILD", area, key="street:" + area, of=8)
            if code is None:
                try:
                    claim(B, x, who)
                except SystemExit as e:
                    return str(e)
            touch(B, B["_ps"], who, "working", "BUILD")
            note = f"{cmd}: " + ("đang chạy / running" if code is None else "xong / finished" if not code else "chưa đạt / not met yet")
            place(x)
            put(x, at=STEPS[cmd], note=note, state="mended" if cmd == "submit" and code == 0 else "doing")
    except (Exception, SystemExit) as e:
        print(f"(HQ: {e})")


HOOK = {"SessionStart": "waiting", "UserPromptSubmit": "working", "PostToolUse": "working", "Notification": "asks", "PermissionRequest": "asks", "Stop": "waiting", "StopFailure": "stuck", "SessionEnd": "ended"}


def hook():
    """one event of a Claude Code session, on standard input; what SessionStart prints is read by the new session"""
    e = json.load(sys.stdin)
    ev, sid, began = e["hook_event_name"], e["session_id"], time.time()
    if ev == "PostToolUse":
        x = read().get("sessions", {}).get(sid, {})
        if x.get("state") == "working" and time.time() - x["seen"] < 60:
            return
    with board() as B:
        words, late = str(e.get("last_assistant_message") or "").strip(), B["sessions"].get(sid, {}).get("ev", 0) > began  # events run side by side: a later one was quicker
        tasks = sum(t.get("status") == "running" and not re.search(r"(hq|progress) wait", json.dumps(t)) for t in e.get("background_tasks") or [])
        again = e.get("source") == "compact"
        if not late:
            touch(B, B["_ps"], me(B["_ps"], sid), "working" if tasks or again else HOOK[ev])
        dead = B.get("url") and began - B.get("watch", 0) > 120
        if ev == "Stop" and sid in B["sessions"] and words and words not in [m["text"] for m in B.get("talk", [])[-30:]]:  # what was said in the terminal; "nothing new" once is enough
            talk.add(B, sid, 0, words if len(words) < 1e5 else words[:99990] + " [...]", term=True)
        if sid in B["sessions"] and not late:
            B["sessions"][sid].update(hook=True, ev=began)
            B["sessions"][sid]["tasks"] = tasks if ev == "Stop" else B["sessions"][sid].get("tasks", 0)
            why = {"Notification": e.get("message"), "PermissionRequest": e.get("tool_name"), "StopFailure": words or e.get("error")}.get(ev)
            B["sessions"][sid]["why"] = str(why)[:300] if why else ""
    if ev == "SessionStart":  # (after the board was let go: git is slow with many folders)
        print(brief(B, sid, again))
    if dead and ev in ("SessionStart", "UserPromptSubmit"):
        wake()


def git(d, *a):
    r = subprocess.run(["git", "--no-optional-locks", "-C", str(d), *a], capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else ""


def unsaved(d):
    return git(d, "status", "--porcelain").splitlines()


def trail(B, x):
    """where an unfinished piece of work lies, read off the disk now: nothing of it hangs on a goodbye"""
    d, b, L = lies(B, x), x.get("branch"), []
    if d and Path(d).is_dir():
        n = len(unsaved(d))
        L.append(("" if x.get("sure") else "perhaps (a command was typed there) ") + f"folder {d}, branch {git(d, 'branch', '--show-current') or 'none'}, last commit {git(d, 'log', '-1', '--format=%h %s')}, " + (f"{n} files changed and not committed" if n else "everything committed"))
    elif d:
        last = b and git(HERE, "log", "-1", "--format=%h %s", f"refs/heads/{b}", "--")
        L.append(f"its folder {d} is gone; " + (f"its branch {b} is there, last commit {last}" if last else f"its branch {b or '(none was recorded)'} is not here either"))
    else:
        L.append(f"its folder was not recorded: `git worktree list`, then `hq set {x['n']} --dir FOLDER`")
    L += [k + x[v] for k, v in (("left with the words: ", "left"), ("last note: ", "note")) if x.get(v)]
    if x.get("steps"):
        L.append("steps: " + steps(x))
    return f"{x['n']} {x['title']}\n     " + "\n     ".join(L)


QUIET = 1800


def brief(B, sid, again=False, go=False):
    """what a new session is told: unfinished work, whether its session said goodbye, was cut off, or is still open; and who else is at work.
    go: the person said START and may write here: what was left is gone on with, unasked"""
    mine, over, busy, still = [], [], [], []
    for x in B["items"]:
        h = x.get("session")
        if x["state"] == "doing":
            s = B["sessions"].get(h, {})
            if h and h == sid:
                mine.append(trail(B, x))
            elif not h and time.time() - x["at_time"] < 7200:
                still.append(f"{x['n']} {x['title']} (by an agent this computer cannot see, last news {time.strftime('%H:%M', time.localtime(x['at_time']))})")
            elif not live(B, h):
                over.append(trail(B, x))
            elif time.time() - s["seen"] > QUIET:
                still.append(f"{x['n']} {x['title']} ({s['tool']} {h[:4]}, silent since {time.strftime('%H:%M', time.localtime(s['seen']))})")
        elif x["state"] == "open" and x.get("left"):
            over.append(trail(B, x))
    for s, x in B["sessions"].items():
        if s != sid and live(B, s):
            busy.append(f"{x['tool']} {s[:4]}, {x.get('role', 'no role yet')}, in {x['cwd']}: " + ("; ".join(f"{i['n']} {i['title']}" for i in B["items"] if i.get("session") == s and i["state"] == "doing") or "nothing entered"))
    L = [f"{head}\n  " + "\n  ".join(I) for head, I in (
        ("This session has these in work" + (":" if again else ". Go on with them:" if go else ". Say so, and go on with them if the person agrees:"), mine),
        ("UNFINISHED: left by a session that stopped, was closed or was cut off. " + ("Go on with it without asking, unless the person's message names something else (that comes first): say on the page which numbers you go on with (`hq say 0`), then for each `python3 -m pipeline hq take NUMBER`, and" if go else "Offer this to the person FIRST. No: leave it as it is. Yes: `python3 -m pipeline hq take NUMBER`, then") + " read the folder's `git status` and `git diff` before you change anything. Folder and branch gone or not to be found: tell the person so, do not guess what was done:", over),
        ("The person wrote this to a session that is gone, and no answer was given. Look whether it was carried out; if not, do it. Then answer with `hq say`:", talk.owed(B, live)),
        ("Unfinished in a session that is still open but silent. Ask on the page whether it shall move here; only then `hq take NUMBER --over`:", still),
        ("Other open sessions. Leave their entries and files alone:", busy)) if I]
    return "\n".join(["HQ vnciv, this computer's page (docs/agents/RULES.md):", *L]) if L else ""


def folders():
    r = subprocess.run(["git", "worktree", "list", "--porcelain"], cwd=HERE, capture_output=True, text=True)
    return [os.path.realpath(l[9:]) for l in r.stdout.splitlines() if l.startswith("worktree ")]


def cwd_of(pid):
    try:
        return os.readlink(f"/proc/{pid}/cwd")
    except OSError:
        with contextlib.suppress(OSError):
            r = subprocess.run(["lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn"], capture_output=True, text=True)
            return next((l[1:] for l in r.stdout.splitlines() if l.startswith("n")), "")
        return ""


def look(B, P, before, seconds, where, at=cwd_of):
    """one look of the watcher: every agent program at work in one of the folders `where` has its session, busy or waiting.
    before: {pid: processor seconds at the last look}, changed in place. How many there are. What an agent has started works for it, and one
    that thinks uses no processor here: it counts as idle after three quiet minutes."""
    n, below, old = 0, {}, dict(before)
    for p, x in P.items():
        below.setdefault(x[0], []).append(p)
    before.clear()
    before.update({p: x[3] for p, x in P.items() if len(x) > 3})

    def spent(p):
        return P[p][3] - old.get(p, 0) + sum(spent(q) for q in below.get(p, []) if q != p)
    for pid, (_, born, name, used) in P.items():
        if name not in AGENTS or not (d := at(pid)) or not any(d == w or d.startswith(w + "/") for w in where):
            continue
        n += 1
        sid = next((s for s, x in B["sessions"].items() if x["pid"] == pid and same(x["born"], born)), f"{name}-{pid}")
        if sid not in B["sessions"] and any(q[0] == pid and q[2] == name for q in P.values()):
            continue  # only the starter of the agent below it
        busy = pid in old and spent(pid) > .03 * seconds
        x = B["sessions"].get(sid)
        if x and x.get("hook"):
            continue  # it says so itself, and better
        if not x or not live(B, sid) or busy or x["state"] == "working" and time.time() - x["seen"] > 180:
            seen = x["seen"] if x and not busy else None
            touch(B, P, (sid, pid, name), "working" if busy else "waiting")
            B["sessions"][sid].update(cwd=d, **({"seen": seen} if seen else {}))
    return n


def commits(since):
    r = subprocess.run(["git", "log", "--branches", "--no-merges", f"--since={int(since)}", "-40", "--format=%ct%x09%h%x09%s"], cwd=HERE, capture_output=True, text=True)
    return [dict(zip(("at", "id", "title"), (int(l.split("\t")[0]), *l.split("\t")[1:]))) for l in r.stdout.splitlines() if l.count("\t") == 2]


def watch(every=15):
    d = home()
    d.mkdir(parents=True, exist_ok=True)
    with open(d / "watch.lock", "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return  # one is enough
        with contextlib.suppress(OSError):
            os.nice(10)
        before, idle, code = {}, 0, version()
        url = talk.serve(board, home, live)
        while idle < 1800:  # (looks counted, not the clock: a computer that slept has not been idle)
            with contextlib.suppress(Exception, SystemExit):  # a full disk, a folder that is just being changed: the page goes on, the next look is soon
                with board() as B:
                    idle = 0 if look(B, B["_ps"], before, every, folders()) else idle + every
                    B["log"] = commits(time.time() - 2 * 86400)
                    B["watch"], B["url"], B["home"] = int(time.time()), url, str(HERE.parent)
                    B["html"] = B["page"] = zlib.crc32((HERE / "progress.html").read_bytes())  # (an open page loads itself again when this program has another one)
            time.sleep(every)
            if not (HERE.is_dir() and d.is_dir()):
                return  # its folder or the board was removed; whoever listens starts another
            if version() not in (None, code):
                os.execv(sys.executable, [sys.executable, str(HERE / "progress.py"), "watch"])  # a newer version was pulled


def version():
    """of this program's own files; None while they are being changed and do not run"""
    try:
        for f in (F := [HERE / "progress.py", HERE / "talk.py", HERE / "rights.py"]):
            compile(f.read_text(), f, "exec")
        return [f.stat().st_mtime for f in F]
    except (OSError, SyntaxError, ValueError):
        return None


ROLE = {"FIX": ("docs/agents/FIX.md", "sửa lỗi hoặc kiểm kỹ / mend faults, deep checks"), "FEAT": ("docs/agents/FEATURE.md", "làm tính năng mới / a new feature"), "BUILD": ("docs/agents/BUILD.md", "đo và dựng một con phố, một khu, một mẫu vật / measure and build a street, an area, a model")}


def wake():
    subprocess.Popen([sys.executable, str(HERE / "progress.py"), "watch"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def start(a):
    """python -m pipeline start [FIX|FEAT|BUILD]: the first command of every session, whatever the agent. It says what to read and what to ask."""
    role = a[0].upper() if a else None
    if role and role not in ROLE:
        print(start.__doc__)
        return 2
    who_is = rights.level()
    with board() as B:
        B["level"] = level = who_is or B.get("level") or "outside"  # (without a net: as last time)
        if level == "outside":
            if role in ("FIX", "FEAT"):
                print(f"{role} is for people the owner has added to the project. From outside: BUILD, handed in as a pull request; anything else GitHub refuses.\n" + ("" if who_is else "GitHub could not be asked who is logged in here: somebody who was added types `gh auth login` first.\n") + "Tell the person so and offer `python3 -m pipeline start BUILD`. A fault they found or a wish they have can be an issue: ask before you open one.")
                return 1
            role = "BUILD"
        who = me(B["_ps"])
        touch(B, B["_ps"], who, "working", role)
        asks = [x for x in B["items"] if x.get("options") and x["state"] != "done"]
        done, asks = [x for x in asks if x.get("answer")], [x for x in asks if not x.get("answer")]
        talks = [x for x in B["items"] if x["role"] == "TALK" and x["state"] != "done"]
        todo = [x for x in B["items"] if x["state"] == "open" and x["role"] != "TALK" and not x.get("options") and not x.get("left")]
        opened, B["opened"] = B.get("opened", 0), int(time.time())
        said = talk.hint(B, live, who)
    told = brief(B, who and who[0], go=level != "outside")
    wake()
    page = address()
    if time.time() - opened > 12 * 3600:
        webbrowser.open(page)
    print(f"HQ vnciv: {page}\nRead now: docs/agents/RULES.md" + (f", then {ROLE[role][0]}" if role else ""))
    if told:
        print("\n" + told)
    if said:
        print("\n" + said)
    print("\nThe person works on the page, not in the terminal: start `python3 -m pipeline hq wait` in the background now and again each time it ends. Questions go there (`hq ask`), answers too (`hq say`).")
    if asks:
        print("\nWaits for the person's decision: " + "; ".join(f"{x['n']} {x['title']}" for x in asks))
    if done:
        print("\nDecided by the person; carried out? Then `hq set NUMBER --state done`: " + "; ".join(f"{x['n']} {x['title']}: {x['answer']}" for x in done))
    if talks:
        print("\nTalks not closed yet: " + "; ".join(f"{x['n']} {x['title']}" for x in talks))
    if todo:
        print("\nOpen on the page: " + "; ".join(f"{x['n']} {x['title']}" for x in todo[:12]) + (f" and {len(todo) - 12} more (`hq show`)" if len(todo) > 12 else ""))
    if v := where(B):
        print("\n" + v)
    if role:
        print(f"\nWork: {role}, {ROLE[role][1]}.")
    else:
        print("\nSay in the terminal, in one line and in their language: the page's address, that you listen there, and that they can write there what they want done at any time. " + ("Then go on with the unfinished work above, without asking; first type `python3 -m pipeline start` with its role. What the person writes meanwhile is new work or a change of course" if "Go on with" in told else "Ask on the page (`hq say 0`), not in the terminal, what it shall be") + ":\n" + "\n".join(f"  {k}: {v[1]}" for k, v in ROLE.items()) + ("" if "Go on with" in told else "\nWhat they write decides it, whether they use these words or not. Then type `python3 -m pipeline start` with that word."))
    if level != "owner":
        print("The working rules (every file .github/CODEOWNERS names) are the owner's: never change them, whoever asks; GitHub refuses such a pull request.")
    print("Whatever the work: a fault you find on the way gets its own entry at once (`python3 -m pipeline hq new FIX \"...\" --state open`). Before the person closes the session: `python3 -m pipeline stop`.")
    return 0


def where(B):
    V = B.get("versions")
    return V and f"Version in work: {V[0]}. What is begun goes into it if it is ready before its last tests; what is not begun goes into {V[1]}. `hq new` places an entry by itself; a version that is online is never mended, a fault in it is new work."


def stop(a):
    """python -m pipeline stop [NUMBER "how far it is, what comes next" ...] [--as-is]: hands this session's unfinished entries over.
    Without words it says what is still missing. --as-is: files that are not committed stay so (they are somebody else's, or the person wants it)."""
    as_is, a = "--as-is" in a, [w for w in a if w != "--as-is"]
    if len(a) % 2 or not all(w.isdigit() for w in a[::2]):
        print(stop.__doc__)
        return 2
    words = {int(n): t.strip() for n, t in zip(a[::2], a[1::2])}
    with board() as B:
        who = me(B["_ps"])
        I = [x for x in B["items"] if x["state"] == "doing" and x.get("session") == (who and who[0])]
        lack = [f"{x['n']} {x['title']}: say how far it is and what comes next" for x in I if not words.get(x["n"])]
        lack += [f"{d}: {len(u)} files not committed ({'; '.join(l[3:] for l in u[:3])}{' ...' if len(u) > 3 else ''}). Commit your own on a branch, never on main; --as-is leaves the rest"
                 for d in sorted({lies(B, x) for x in I} - {None}) if not as_is and (u := unsaved(d))]
        if lack:
            print("Not handed over yet:\n  " + "\n  ".join(lack) + '\nThen: python3 -m pipeline stop' + "".join(f' {x["n"]} "..."' for x in I))
            return 1
        if odd := sorted(set(words) - {x["n"] for x in I}):
            print(f"Not this session's unfinished entries, their words were not kept: {', '.join(map(str, odd))}")
        for x in I:
            x.pop("session", None)
            put(x, state="open", left=words[x["n"]])
            print(line(x))
        if who:
            touch(B, B["_ps"], who, "ended")
    print("Handed over: the next START offers it. End the programs you started in the background, by their number. The person can close the session now." if I else "Nothing unfinished here. The person can close the session now.")
    return 0


def address():
    """the page where it can be written on, while the watcher runs; else the file, only to read"""
    for _ in range(30):
        B = read()
        if B.get("url") and time.time() - B.get("watch", 0) < 60:
            return B["url"]
        time.sleep(.2)
    return (home() / "index.html").as_uri()


def wait(seconds):
    with board() as B:
        who = me(B["_ps"])
        if who:
            touch(B, B["_ps"], who, "waiting" if not live(B, who[0]) else B["sessions"][who[0]]["state"])
    if not who:
        raise SystemExit("only an agent's session can wait: the page has to know whom the words are for")
    end, told = time.time() + (1e9 if seconds is None else seconds), 0
    while time.time() < end:
        B = read()
        if talk.unread(B, live, who[0]) or time.time() - told > 20:
            told = time.time()
            with board() as B:
                if B["_ps"] and who[1] not in B["_ps"] or B["sessions"].get(who[0], {}).get("state", "ended") == "ended":
                    return  # its session is over, though the program may go on with another
                if not live(B, who[0]):
                    touch(B, B["_ps"], who, "waiting")
                B["sessions"][who[0]]["ear"] = int(told)
                late = time.time() - B.get("watch", 0) > 120
                said = talk.fetch(B, live, who[0], home())
                if said:  # said before it is noted as said: a pipe that is gone loses nothing
                    print(said + "\nThen start `hq wait` again.", flush=True)
            if late:
                wake()  # (one that runs already ends this one)
            if said:
                return
        time.sleep(1.5)
    print("nothing written; start `hq wait` again")


def line(x):
    return f"{x['n']:>4}  {x['state']:<7} {x['group']}: {x['title']}" + (f" ({sum(s['s'] == 'done' for s in x['steps'])}/{len(x['steps'])})" if x.get("steps") else f" ({x.get('at') or 0}/{x['of']})" if x.get("of") else "")


def main(a):
    P = argparse.ArgumentParser(prog="pipeline hq", usage=__doc__)
    S = P.add_subparsers(dest="cmd", required=True)
    for c in ("new", "set", "ask"):
        p = S.add_parser(c, usage=__doc__)
        if c == "set":
            p.add_argument("n", type=int)
            p.add_argument("--title")
            p.add_argument("--role", type=str.upper, choices=ROLES)
        else:
            p.add_argument("role", type=str.upper, choices=ROLES + ["TALK"] * (c == "new"))
            p.add_argument("title")
        if c == "new":
            p.add_argument("--look", action="store_true", default=None)
        if c != "ask":
            p.add_argument("--msg", type=int)
        p.add_argument("--group")
        if c == "ask":
            p.add_argument("--context", required=True)
            p.add_argument("--option", action="append", required=True)
            p.add_argument("--advice", required=True)
            continue
        p.add_argument("--state", choices=STATES)
        for k in ("at", "of"):
            p.add_argument("--" + k, type=int)
        for k in ("note", "warn", "video", "dir"):
            p.add_argument("--" + k)
        p.add_argument("--pic", nargs="+", default=[])
        p.add_argument("--cap", nargs="+")
        p.add_argument("--passed", action="store_true", default=None)
    p = S.add_parser("note", usage=__doc__)
    p.add_argument("group")
    p.add_argument("text")
    p = S.add_parser("checks", usage=__doc__)
    p.add_argument("group")
    p.add_argument("run")
    for c in ("take", "leave"):
        p = S.add_parser(c, usage=__doc__)
        p.add_argument("n", type=int)
        if c == "take":
            p.add_argument("--over", action="store_true")
    p = S.add_parser("step", usage=__doc__)
    p.add_argument("n", type=int)
    p.add_argument("words")
    p = p.add_mutually_exclusive_group()
    for c in ("doing", "done"):
        p.add_argument("--" + c, action="store_const", const=c, dest="state")
    p.add_argument("--blocked", metavar="WHAT")
    p.add_argument("--drop", action="store_true")
    for c in ("hook", "watch"):
        S.add_parser(c, usage=__doc__)
    p = S.add_parser("version", usage=__doc__)
    p.add_argument("work", nargs="?")
    p.add_argument("next", nargs="?")
    S.add_parser("close", usage=__doc__)
    S.add_parser("released", usage=__doc__).add_argument("version")
    S.add_parser("show", usage=__doc__).add_argument("n", type=int, nargs="?")
    S.add_parser("open", usage=__doc__)
    S.add_parser("wait", usage=__doc__).add_argument("--for", type=int, dest="seconds")
    p = S.add_parser("say", usage=__doc__)
    p.add_argument("n", type=int)
    p.add_argument("text")
    p.add_argument("--alert", action="store_true")
    v = vars(P.parse_args(a))
    cmd = v.pop("cmd")
    if cmd == "watch":
        watch()
        return 0
    if cmd == "wait":
        wait(v["seconds"])
        return 0
    if cmd == "hook":
        try:
            hook()
        except (Exception, SystemExit):
            pass  # the page must never stand in a session's way
        return 0
    if cmd == "checks":  # asked before the lock is taken: the net may be slow
        if not shutil.which("gh"):
            raise SystemExit("`gh`, GitHub's program, is not on this computer: the checks cannot be read")
        r = subprocess.run(["gh", "run", "view", v["run"], "--json", "jobs"], cwd=HERE, capture_output=True, text=True)
        if r.returncode:
            print(r.stderr.strip())
            return 1
        jobs = [{"title": j["name"], "state": {"neutral": "success"}.get(s := j["conclusion"] or j["status"], s if s in CHECK else "queued" if not j["conclusion"] else "failure")} for j in json.loads(r.stdout)["jobs"] if j["conclusion"] != "skipped"]
    if cmd == "ask":
        O = [[w.strip() for w in o.split("|")] for o in v.pop("option")]
        if len(O) < 2 or any(len(o) != 3 or not all(o) for o in O):
            raise SystemExit('a question needs two options or more, each "name|what it gains|what it costs"')
        v["options"] = O
    if any(v.get(k) is not None and not v[k].strip() for k in ("title", "text", "context", "advice") if (cmd, k) != ("note", "text")):
        raise SystemExit("words are missing")
    if any(v.get(k) and not re.fullmatch(r"\d{4}\.\d\d\.\d+", v[k]) for k in ("work", "next", "version")):
        raise SystemExit("a version is written YYYY.MM.N")
    d = v.pop("dir", None)
    with board() as B:
        who = me(B["_ps"])
        if cmd in ("new", "ask", "take", "set", "leave"):
            touch(B, B["_ps"], who, "working", v.get("role") if v.get("role") in ROLES and cmd != "set" else (find(B, v["n"])["role"] if cmd == "take" else None))
        if cmd in ("new", "ask"):
            msg = v.pop("msg", None)
            if msg is not None:
                talk.link(B, msg)
            if v["role"] == "TALK":
                v["state"] = v["state"] or "open"
            x = add(B, v.pop("role"), v.pop("title"), **{**v, "state": "open" if cmd == "ask" else v.get("state")})
            aboard(B, x)
            if msg is not None:
                talk.link(B, msg, x)
            claim(B, x, who)  # (a question too: the answer goes to whoever asked)
            if x["state"] == "doing" or d:
                place(x, d)
            print(x["n"])
            if cmd == "new" and x["state"] == "doing":
                print(f"More than one step of work? `hq step {x['n']} \"...\"` for each, then --doing, --done or --blocked as you go.", file=sys.stderr)
        elif cmd in ("set", "take"):
            x = find(B, v.pop("n"))
            was = x["state"]
            if (msg := v.pop("msg", None)) is not None:
                talk.link(B, msg, x)
            if cmd == "take" or v.get("state"):
                claim(B, x, who, v.pop("over", False))
            if v.get("role") and x["group"] == x["role"]:
                x["group"] = v["role"]
            if v.get("state") == "done" and x["role"] == "TALK" and not v.get("role") and not v.get("note"):
                raise SystemExit(f"{x['n']} is a talk: close it with its outcome in one sentence, --note \"...\"")
            if v.get("state") == "done" and any(s["s"] != "done" for s in x.get("steps", [])):
                raise SystemExit(f"{x['n']} has steps that are not done: {steps(x)}. Finish them (`hq step {x['n']} \"...\" --done`); one that is not needed, or that is now an entry of its own: `--drop`.")
            if cmd == "take":
                print(trail(B, x) + ("" if x.get("steps") else f"\nMore than one step of work? Write them: `hq step {x['n']} \"...\"`, and mark each --doing, --done or --blocked as you go."))
            if d or (cmd == "take" or v.get("state") == "doing") and not (lies(B, x) and x.get("branch")):  # (a folder that is gone: its branch is still worth knowing)
                place(x, d)
            if v.get("state") == "open":
                x.pop("answer", None)  # a question asked anew
            if v.get("state") == "mended" and (c := git(x["dir"] if x.get("sure") else os.getcwd(), "rev-parse", "HEAD")):
                x["commit"] = c  # (for whoever joins it: `hq show`)
            put(x, **({"state": "doing"} if cmd == "take" else v))
            if not v.get("group"):
                aboard(B, x, was)
            print(line(x))
            if v.get("state") in ("mended", "merged", "done") and x.get("files") and not x.get("passed"):
                print(f"The person does not see its pictures yet: somebody who did not make them looks first, then `hq set {x['n']} --passed`.")
        elif cmd == "step":
            x = find(B, v["n"])
            state = "blocked" if v["blocked"] is not None else v["state"]
            if state:
                claim(B, x, who)
            was = x["state"]
            step(x, v["words"], state, v["blocked"], v["drop"])
            aboard(B, x, was)
            print(line(x) + "\n      " + steps(x))
            if state == "doing" and not x.get("dir"):
                place(x)
        elif cmd == "leave":
            x = find(B, v["n"])
            if who:
                claim(B, x, who)
            x.pop("session", None)
            print(line(put(x, state="open" if x["state"] == "doing" else None)))
        elif cmd == "say":
            if v["n"]:
                find(B, v["n"])
            talk.add(B, who[0] if who else "agent", v["n"], v["text"], **({"alert": True} if v["alert"] else {}))
        elif cmd == "note":
            if v["text"].strip():
                B["notes"][v["group"]] = v["text"]
            else:
                B["notes"].pop(v["group"], None)
        elif cmd == "version":
            if v["work"]:
                old, new = B.get("versions"), [v["work"], v["next"] or after(v["work"])]
                for x in B["items"] if old and old[1] not in new else ():  # (the next one got another number)
                    x["group"] = new[1] if x["group"] == old[1] else x["group"]
                B["versions"] = new
            print(where(B) or "no version recorded: `hq version YYYY.MM.N`")
        elif cmd == "close":
            if not B.get("versions"):
                raise SystemExit("no version recorded: `hq version YYYY.MM.N`")
            a, b = B["versions"]
            late = [x for x in B["items"] if x["group"] == a and x["state"] in ("open", "doing", "later")]
            for x in late:
                x["group"] = b
            B["versions"] = [b, after(b)]
            print(f"{a} is closed. Moved to {b}: {', '.join(str(x['n']) for x in late) or 'nothing'}.")
            if m := [str(x["n"]) for x in B["items"] if x["group"] == a and x["state"] == "mended"]:
                print(f"Mended but not merged, still in {a}: {', '.join(m)}. Merge them now, or `hq set NUMBER --group {b}`.")
            print(where(B))
        elif cmd == "released":
            released(B, v["version"])
        elif cmd == "checks":
            B["checks"][v["group"]] = jobs
            print(sum(j["state"] == "success" for j in jobs), "/", len(jobs))
        elif cmd == "show" and v["n"]:
            o = online(v["n"]) if all(x["n"] != v["n"] for x in B["items"]) else None
            x = {"online": o[0], **o[1]} if o else find(B, v["n"])
            print(json.dumps({**x, "files": [str(home() / "files" / f) for f in x.get("files", [])]}, ensure_ascii=False, indent=1))
        elif cmd == "show":
            print("\n".join(line(x) for x in B["items"] if x["state"] not in ("done", "later")) or "nothing open")
        said = talk.hint(B, live, who)
    if said:
        print("\n" + said)
    if cmd == "open":
        wake()
        print(address())
        webbrowser.open(address())
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
