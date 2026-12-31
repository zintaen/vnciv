"""HQ as a place to work: read, decide, write to the agent (docs/agents/RULES.md, "Working on the page").
The watcher (progress.py) serves the page on this computer only. What the person writes lies in the board's `talk` until the session it is
for fetches it (`hq wait`, `hq next`), so it needs no particular agent; an answer goes back with `hq say`."""
import base64
import contextlib
import json
import re
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if __package__:
    from . import rights
else:  # (as a script: the watcher)
    import rights

ROOT = Path(__file__).resolve().parents[1]

PORTS = range(8770, 8780)
KIND = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf"}
EAR = 60


def add(B, by, n, text, to=None, **kw):
    T = B.setdefault("talk", [])
    m = {"id": B.get("said", 0) + 1, "at": int(time.time()), "by": by, "n": n, "text": text, "to": to, **kw}
    B["said"] = m["id"]
    T.append(m)
    T[:] = [m for i, m in enumerate(T) if i >= len(T) - 500 or m["by"] == "person" or m["n"] or m.get("alert")]  # only what agents said in passing goes
    return m


def link(B, msg, x=None):
    """entry x goes on with what the person wrote in message msg: it stands in both threads"""
    m = next((m for m in B.get("talk", []) if m["id"] == msg and m["by"] == "person"), None)
    if not m:
        raise SystemExit(f"no message {msg} of the person")
    if x and x["n"] != m["n"] and x["n"] not in m.setdefault("entries", []):
        m["entries"].append(x["n"])


def hears(B, live, n):
    """the session a message about entry n goes to: who holds the entry, else who listens, else who was last at work"""
    x = next((x for x in B["items"] if x["n"] == n), {})
    if live(B, x.get("session")):
        return x["session"]
    return max((s for s in B["sessions"] if live(B, s)), key=lambda s: (time.time() - B["sessions"][s].get("ear", 0) < EAR, bool(B["sessions"][s].get("ear")), B["sessions"][s]["seen"]), default=None)


def unread(B, live, sid):
    """for this session, or for one that is gone. Choices about the rules wait until the person has made none for a minute: they come as one message"""
    return [m for m in B.get("talk", []) if m["by"] == "person" and not m.get("got") and m.get("hold", 0) < time.time() and (m["to"] == sid or not live(B, m["to"]))]


HOLD = 60  # seconds without a further choice


def gather(B, rule, text):
    """the choice joins the message of choices nobody has read yet. text "": taken back before anybody read it. False: there is none (or it is not in it)"""
    m = next((m for m in reversed(B.get("talk", [])) if m.get("rules") and not m.get("got")), None)
    if not m or not text and rule not in m["rules"]:
        return False
    m["rules"].pop(rule, None)
    if text:
        m["rules"][rule] = text
    if not m["rules"]:
        B["talk"].remove(m)
    m.update(text="\n".join(m["rules"].values()), at=int(time.time()), hold=time.time() + HOLD)
    return True


def answer(B, sid, what, option, conflicts=()):
    """the person chose in the terminal: the same as a press on "Chọn", noted as heard already, so that nobody is told again"""
    if what.isdecimal():
        x = next((x for x in B["items"] if x["n"] == int(what)), None)
        if not x or not x.get("options"):
            raise SystemExit(f"{what} is not a question")
        n, O, was = x["n"], [o[0] for o in x["options"]], x.get("answer")
    else:
        what = what.removeprefix("mau-thuan-")
        c = next((c for c in conflicts if c["id"] == what), None)
        if not c:
            raise SystemExit(f"no question or contradiction {what}. Contradictions: " + ", ".join(c["id"] for c in conflicts))
        n, O, was, what = 0, [o if isinstance(o, str) else o[0] for o in c["say"]] or ["Nhờ trợ lý viết cách gộp"], B.get("rules", {}).get("mau-thuan-" + what, {}).get("choice"), "mau-thuan-" + what
    t = option.strip()
    i = int(t) - 1 if t.isdecimal() else ord(t.upper()) - 65 if len(t) == 1 and t.isascii() and t.isalpha() else next((i for i, o in enumerate(O) if o.lower() == t.lower()), -1)
    if not 0 <= i < len(O):
        raise SystemExit("no such option: " + "; ".join(f"{k} or {chr(64 + k)}: {o}" for k, o in enumerate(O, 1)))
    if was == O[i]:
        return O[i]
    if was:
        raise SystemExit(f"answered already: {was}. If the person has changed their mind: " + (f"`hq set {n} --state open`, then this again" if n else "they press \"Chốt lại\" on the page"))
    if n:
        x["answer"] = O[i]
    else:
        B.setdefault("rules", {})[what] = {"choice": O[i], "at": time.time()}
    add(B, "person", n, ("" if n else f"Chỗ mâu thuẫn “{c['title']}”. ") + f"Bạn đã chọn ở cửa sổ lệnh: {O[i]}", sid, got=int(time.time()), term=True)
    return O[i]


def fetch(B, live, sid, home):
    """the words of the person for this session, once"""
    L = []
    for m in unread(B, live, sid):
        m.update(got=int(time.time()), to=sid)
        x = next((x for x in B["items"] if x["n"] == m["n"]), None)
        L.append(f"[{time.strftime('%H:%M', time.localtime(m['at']))}, message {m['id']}] " + (f"about {x['n']} \"{x['title']}\" (a wish in it: a step of this entry, `hq step {x['n']} \"...\"`, and set the entry to doing: the finished picture comes back under this number, passed by a second viewer; really another matter: `hq new ROLE \"...\" --msg {m['id']}`; say in the answer which)" if x else f"not about one entry (new work in it: make the entry yourself with `hq new ROLE \"...\" --msg {m['id']}`, answer there, begin; a subject to talk about: the same with TALK)") + (f", {m['spot']}" if m.get("spot") else "") + f": {m['text']}" + (f"\n    picture: {home / 'files' / m['pic']}" if m.get("pic") else "") + f"\n    answer: python3 -m pipeline hq say {m['n'] if x else 0} \"...\"")
    return "The person wrote in HQ:\n" + "\n".join(L) if L else ""


def owed(B, live):
    """what the person wrote and a session fetched that is gone now, without a word of an agent after it (what a session said last in the terminal does not count)"""
    said, X = {}, {x["n"]: x for x in B["items"]}
    for m in B.get("talk", []):
        if m["by"] != "person" and not m.get("term"):
            said[m["n"]] = m["id"]
    return [f"{m['n'] or 'not about one entry'}, {time.strftime('%d.%m. %H:%M', time.localtime(m['at']))}: {m['text']}" + (f" (picture {m['pic']})" if m.get("pic") else "") + f" -> hq say {m['n']}"
            for m in B.get("talk", []) if m["by"] == "person" and m.get("got") and not m.get("term") and not live(B, m["to"]) and not m.get("entries") and said.get(m["n"], 0) < m["id"]
            and not X.get(m["n"], {}).get("answer") and X.get(m["n"], {"state": "done" if m["n"] else ""})["state"] != "done" and time.time() - m["at"] < 7 * 86400][-10:]


def hint(B, live, who):
    """for every other command: only `hq wait` and `hq next` take the words, because a session's helpers type commands in its name too"""
    n = len(unread(B, live, who[0])) if who else 0
    return f"{n} new message{'s' * (n > 1)} from the person in HQ, unread. The session that talks with the person runs `python3 -m pipeline hq next` now; a helper of it tells it so." if n else ""


def busy():
    api = sys.modules.get("pipeline.devapi")
    return bool(api and api.busy())


def site():
    """what `pipeline serve` sends, with the asset manager and its API: HQ's part Tài nguyên. A checkout where that cannot be loaded still has its board."""
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    try:
        from pipeline.__main__ import _range_handler, _with_picker
        return _with_picker(_range_handler())
    except Exception as e:
        print(f"HQ goes on without the asset manager: {type(e).__name__}: {e}", file=sys.stderr)
        return SimpleHTTPRequestHandler


def rules():
    """the game's rules and numbers as they stand in its files (pipeline/wiki.py)"""
    from pipeline import kept, wiki
    return json.dumps(kept.kept("wiki", wiki.build, None, ROOT / "data/interim/wiki_kept.json", (wiki.__file__,)).get(), ensure_ascii=False).encode()


def ready():
    """counted when the server starts, before the first person asks"""
    with contextlib.suppress(Exception):  # (whoever asks is told what is wrong)
        from pipeline import devapi
        devapi.level(False, {})
        rules()
        devapi.standard(devapi.ROOT, devapi.ROOT, "owner")


ALL, TEAM, OWNER = ("owner", "member", "outside"), ("owner", "member"), ("owner",)
# Who may do what in HQ, as its help shows it. The checks stand where the work is done (devapi, review, progress, below); tests/test_hq_parts.py
# tries every line at the server with all three levels, so a line that says something else than the server does is red.
RIGHTS = [dict(id=i, who=w, vi=(k, v), en=(e, t)) for i, w, k, v, e, t in (
    ("look", ALL, "Xem", "Mọi việc, mẫu, phố và quy luật", "See", "All work, models, streets and rules"),
    ("write", ALL, "Tạo", "Nhắn, hỏi, gửi ảnh cho trợ lý", "Create", "Write to the agent, ask, send a picture"),
    ("build", ALL, "Tạo", "Việc BUILD: nhận dựng mẫu hoặc phố", "Create", "BUILD work: take on a model or a street"),
    ("report", ALL, "Tạo", "Báo lỗi game: HQ soạn sẵn, bạn tự bấm gửi trên GitHub", "Create", "A fault report: HQ writes it out, you press Submit on GitHub"),
    ("task", TEAM, "Tạo", "Việc sửa lỗi và tính năng, giao một trao đổi thành việc", "Create", "Work on faults and features, a talk made a task"),
    ("remark", ALL, "Sửa", "Ghi nhận xét, chỉ chỗ cần sửa của mẫu", "Change", "Remarks on a model, spots to be mended"),
    ("decide", TEAM, "Sửa", "Chọn câu trả lời, chốt chỗ mâu thuẫn", "Change", "Choose an answer, settle a contradiction"),
    ("edit", TEAM, "Sửa", "Sửa thẳng số liệu, thay tệp mẫu, trả về bản cũ", "Change", "Change figures, replace a model's file, bring back an older one"),
    ("own", ALL, "Xoá", "Bỏ nhận xét của chính mình", "Delete", "One's own remark"),
    ("theirs", OWNER, "Xoá", "Bỏ dấu của chủ dự án", "Delete", "A mark of the owner"),
    ("accept", TEAM, "Nhận", "Bài gửi từ ngoài: nhận, hoặc yêu cầu sửa", "Accept", "What is handed in from outside: accept, or ask for changes"),
    ("issue", TEAM, "Nhận", "Lỗi được báo: nhận thành việc, ghi là trùng hay không phải lỗi, xem và xoá hình", "Accept", "Reported faults: made a task, the same as another, or no fault; their pictures seen and deleted"),
    ("good", OWNER, "Nhận", "Chấm “Đạt” cho một mẫu", "Accept", "The mark “Good” on a model"),
    ("street", OWNER, "Nhận", "Duyệt một con phố đã đo vào game", "Accept", "The yes that puts a measured street into the game"))]


class Refused(Exception):
    """this person may not do it"""


def serve(board, home, live):
    """the page on 127.0.0.1; its address, or None"""
    Site = site()

    class H(Site):
        timeout = 30  # (somebody who connects and says nothing)
        ours_too = False  # an answer of the site, not of the board

        def __init__(self, *a):
            super().__init__(*a, directory=str(ROOT / "web"))

        def end_headers(self):
            if self.ours_too:
                self.send_header("X-Frame-Options", "SAMEORIGIN")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Cross-Origin-Resource-Policy", "same-origin")
                if not self.path.startswith("/dev-api/"):
                    self.send_header("Cache-Control", "no-cache")  # (asked again each time, sent again only when it changed)
            super().end_headers()

        def list_directory(self, path):
            self.send_error(404)

        def do_HEAD(self):
            self.send(405)

        def the_site(self):
            """a file of web/, the asset manager's API, or the game itself; no service worker: it would keep HQ as it was"""
            p = self.path.split("?")[0]
            if Site is SimpleHTTPRequestHandler or p == "/sw.js":
                return self.send(404)
            if p in ("/index.html", "/travel", "/travel/", "/travel.html"):
                from pipeline.build import pack
                pack.ensure()
            if p.startswith("/assets/") and not Path(self.translate_path(p)).exists():
                from tools import store
                with contextlib.suppress(OSError, ValueError):  # (no net, no such file: the page says that there is none)
                    store.web_one("web" + p, ROOT)
            self.ours_too = True
            super().do_GET()

        def log_message(self, *a):
            pass

        def ours(self, post=False, page=False):
            """only this page itself: no other site may read it or write in the person's name, whatever name leads here"""
            host = self.headers.get("Host", "")
            return host in (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}") and (page or self.headers.get("Sec-Fetch-Site", "same-origin") in ("same-origin", "none")) and (
                not post or self.headers.get("Origin") == "http://" + host and self.headers.get("Content-Type") == "application/json")

        def send(self, code, data=b"", **h):
            self.send_response(code)
            for k, v in {"Content-Length": len(data), "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN" if h.get("Content_Type") == "application/pdf" else "DENY", **{k.replace("_", "-"): v for k, v in h.items()}}.items():
                self.send_header(k, str(v))
            with contextlib.suppress(ConnectionError):  # (a browser that has seen enough of a clip hangs up)
                self.end_headers()
                self.wfile.write(data)

        def do_GET(self):
            self.ours_too = False
            p = self.path.split("?")[0].lstrip("/")
            if not self.ours(page=not p):  # (the bare page holds nothing; the file on the disk leads here)
                return self.send(403)
            if p == "wiki.json":
                try:
                    return self.send(200, rules(), Content_Type="application/json; charset=utf-8")
                except Exception as e:
                    return self.send(500, f"{type(e).__name__}: {e}".encode(), Content_Type="text/plain; charset=utf-8")
            if p == "rights.json":
                return self.send(200, json.dumps(RIGHTS, ensure_ascii=False).encode(), Content_Type="application/json; charset=utf-8")
            if p in ("guide/BUILD_GUIDE.md", "guide/MAINTAINER_GUIDE.md"):
                f = ROOT / "docs" / p[6:]
                return self.send(200, f.read_bytes(), Content_Type="text/plain; charset=utf-8") if f.is_file() else self.send(404)
            if p == "data/catalogue/state.json":
                from pipeline import catalogue
                try:
                    return self.send(200, catalogue.state_now(), Content_Type="application/json; charset=utf-8")
                except (OSError, ValueError):
                    return self.send(404)
            if p and p != "data.js" and not p.startswith("files/"):
                return self.the_site()
            f = home() / p if p else Path(__file__).with_name("progress.html")  # (its own: sessions in older folders write theirs)
            if not re.fullmatch(r"|data\.js|files/[\w-][\w.-]*", p) or not f.is_file():
                return self.send(404)
            r, size = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", "")), f.stat().st_size
            kind = "application/octet-stream" if p.startswith("files/") and f.suffix.lower() in (".html", ".js") else KIND.get(f.suffix.lower(), "application/octet-stream")
            with open(f, "rb") as o:
                if r and int(r[1]) < size and int(r[2] or size) >= int(r[1]):  # (clips: a browser wants pieces, and gets at most 4 MB at once)
                    a = int(r[1])
                    o.seek(a)
                    data = o.read(min(int(r[2] or size) - a + 1, 4 << 20))
                    return self.send(206, data, Content_Type=kind, Content_Range=f"bytes {a}-{a + len(data) - 1}/{size}", Accept_Ranges="bytes")
                self.send(200, o.read(), Content_Type=kind, Accept_Ranges="bytes")

        def do_POST(self):
            self.ours_too = self.path.startswith("/dev-api/")
            if self.ours_too and Site is not SimpleHTTPRequestHandler:
                from pipeline import devapi
                return devapi.handle(self)
            size = self.headers.get("Content-Length", "")
            if not self.ours(True) or not size.isdecimal() or int(size) > 15e6:
                return self.send(403)
            try:
                v = json.loads(self.rfile.read(int(size)))
                with board() as B:
                    self.take(B, v)
            except (ValueError, LookupError, TypeError, AttributeError, OverflowError, RecursionError) as e:
                return self.send(400, str(e).encode())
            except Refused as e:
                return self.send(403, str(e).encode())
            self.send(204)

        def take(self, B, v):
            if self.path == "/seen":
                B["seen"] = {**B.get("seen", {}), **{str(int(n)): int(r) for n, r in v["seen"].items()}}  # (two open tabs do not undo each other)
                return
            if self.path == "/sign":  # (HQ 281: pipeline/stuck.py)
                from pipeline import stuck
                return stuck.switch(B, v["on"]) if "on" in v else stuck.add(B, v["k"], v["what"], v.get("n"), page=True)
            if self.path != "/say":
                raise ValueError("unknown")
            n, text = int(v.get("n") or 0), str(v.get("text") or "").strip()
            x = next((x for x in B["items"] if x["n"] == n), None)
            if n and not x:
                raise ValueError("no such entry")
            if len(text) > 200000:
                raise ValueError("too long")  # (never cut in silence)
            if v.get("key") and any(m.get("key") == v["key"] for m in B.get("talk", [])[-50:]):
                return  # sent again because the answer got lost on the way
            kw = {"key": str(v["key"])[:40]} if v.get("key") else {}
            kw |= {"spot": str(v["spot"])[:80]} if v.get("spot") else {}
            if (v.get("pick") is not None or v.get("undo") or v.get("rule")) and not rights.decides(B.get("level")) and not (x or {}).get("sign"):  # (what this HQ proposes about itself is its person's to choose)
                raise Refused("Chủ dự án quyết việc này.")
            if rule := v.get("rule"):  # decided or proposed about a law of the game (part Quy luật); a B without "rules" is an older one
                R = B.setdefault("rules", {})
                if not re.fullmatch(r"[a-z0-9-]{1,80}", str(rule)) or not v.get("undo") and not str(v.get("choice") or "").strip():
                    raise ValueError("no such rule")
                if v.get("undo"):
                    text = f"Rút lại điều đã ghi ở mục luật {rule}: {R.pop(rule)['choice']}. Khoan làm theo."
                    if gather(B, rule, ""):
                        return
                else:
                    R[rule] = {"choice": str(v["choice"]).strip()[:600], "at": time.time()}
                    text = text or f"{rule}: {R[rule]['choice']}"
                if gather(B, rule, text):
                    return
                kw |= {"rules": {rule: text}, "hold": time.time() + HOLD}
            elif v.get("pick") is not None:
                if x.get("answer"):
                    raise ValueError("answered already")
                if int(v["pick"]) < 0:
                    raise ValueError("no such option")
                x["answer"] = x["options"][int(v["pick"])][0]
                text = f"Chọn: {x['answer']}" + (f". {text}" if text else "")
            elif v.get("undo") and x.get("was"):  # (made a task by a slip of the hand; not once it is begun)
                if x["state"] != "open":
                    raise ValueError("begun already")
                x["role"], x["group"], x["state"] = x.pop("was")
                text = "Bỏ giao việc: vẫn chỉ là trao đổi."
            elif v.get("undo"):  # (whoever has read the choice reads this too)
                if not x.get("answer") or x["state"] == "done":
                    raise ValueError("nothing to take back")
                text = f"Bỏ chọn: {x.pop('answer')}. Đang chọn lại, khoan làm theo."
            if v.get("task") and not rights.decides(B.get("level")):  # (its own agent takes on BUILD, nothing else: docs/agents/RULES.md)
                raise Refused("Từ ngoài dự án chỉ nhận việc BUILD. Lời này vẫn là trao đổi.")
            if v.get("task"):
                if x["role"] != "TALK":
                    raise ValueError("a task already")
                x["was"] = [x["role"], x["group"], x["state"]]
                x.update(role="FEAT", group=(B.get("versions") or ["", "FEAT"])[1], state="open")
                text = "Giao thành việc." + (f" {text}" if text else "")
            if v.get("pic"):
                kind, data = re.fullmatch(r"data:image/(png|jpeg|webp);base64,(.+)", v["pic"]).groups()
                kw["pic"] = f"said-{B.get('said', 0) + 1}.{kind}"
                (home() / "files").mkdir(exist_ok=True)
                (home() / "files" / kw["pic"]).write_bytes(base64.b64decode(data, validate=True))
            if not text and not kw.get("pic"):
                raise ValueError("empty")
            to = v.get("to") if live(B, v.get("to")) else hears(B, live, n)
            add(B, "person", n, text, to, **kw)

    for p in PORTS:
        try:
            s = ThreadingHTTPServer(("127.0.0.1", p), H)
        except OSError:
            continue
        s.daemon_threads = True
        threading.Thread(target=s.serve_forever, daemon=True).start()
        if p:  # (a server for a person, not one of the tests)
            threading.Thread(target=ready, daemon=True).start()
        return f"http://127.0.0.1:{s.server_port}/"  # (PORTS (0,), in the tests: any free one)
