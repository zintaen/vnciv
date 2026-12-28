"""HQ as a place to work: read, decide, write to the agent (docs/agents/RULES.md, "Working on the page").
The watcher (progress.py) serves the page on this computer only. What the person writes lies in the board's `talk` until the session it is
for fetches it (`hq wait`), so it needs no particular agent; an answer goes back with `hq say`."""
import base64
import contextlib
import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORTS = range(8770, 8780)
KIND = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime"}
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
    return max((s for s in B["sessions"] if live(B, s)), key=lambda s: (time.time() - B["sessions"][s].get("ear", 0) < EAR, B["sessions"][s]["seen"]), default=None)


def unread(B, live, sid):
    """for this session, or for one that is gone"""
    return [m for m in B.get("talk", []) if m["by"] == "person" and not m.get("got") and (m["to"] == sid or not live(B, m["to"]))]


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
            for m in B.get("talk", []) if m["by"] == "person" and m.get("got") and not live(B, m["to"]) and not m.get("entries") and said.get(m["n"], 0) < m["id"]
            and not X.get(m["n"], {}).get("answer") and X.get(m["n"], {"state": "done" if m["n"] else ""})["state"] != "done" and time.time() - m["at"] < 7 * 86400][-10:]


def hint(B, live, who):
    """for every other command: only `hq wait` takes the words, because a session's helpers type commands in its name too"""
    n = len(unread(B, live, who[0])) if who else 0
    return f"{n} new message{'s' * (n > 1)} from the person in HQ, unread. The session that talks with the person runs `python3 -m pipeline hq wait` now; a helper of it tells it so." if n else ""


def serve(board, home, live):
    """the page on 127.0.0.1; its address, or None"""

    class H(BaseHTTPRequestHandler):
        timeout = 30  # (somebody who connects and says nothing)

        def log_message(self, *a):
            pass

        def ours(self, post=False, page=False):
            """only this page itself: no other site may read it or write in the person's name, whatever name leads here"""
            host = self.headers.get("Host", "")
            return host in (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}") and (page or self.headers.get("Sec-Fetch-Site", "same-origin") in ("same-origin", "none")) and (
                not post or self.headers.get("Origin") == "http://" + host and self.headers.get("Content-Type") == "application/json")

        def send(self, code, data=b"", **h):
            self.send_response(code)
            for k, v in {"Content-Length": len(data), "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", **{k.replace("_", "-"): v for k, v in h.items()}}.items():
                self.send_header(k, str(v))
            with contextlib.suppress(ConnectionError):  # (a browser that has seen enough of a clip hangs up)
                self.end_headers()
                self.wfile.write(data)

        def do_GET(self):
            p = self.path.split("?")[0].lstrip("/") or "index.html"
            if not self.ours(page=p == "index.html"):  # (the bare page holds nothing; the file on the disk leads here)
                return self.send(403)
            f = Path(__file__).with_name("progress.html") if p == "index.html" else home() / p  # (its own: sessions in older folders write theirs)
            if not re.fullmatch(r"index\.html|data\.js|files/[\w-][\w.-]*", p) or not f.is_file():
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
            size = self.headers.get("Content-Length", "")
            if not self.ours(True) or not size.isdecimal() or int(size) > 15e6:
                return self.send(403)
            try:
                v = json.loads(self.rfile.read(int(size)))
                with board() as B:
                    self.take(B, v)
            except (ValueError, LookupError, TypeError, AttributeError, OverflowError, RecursionError) as e:
                return self.send(400, str(e).encode())
            self.send(204)

        def take(self, B, v):
            if self.path == "/seen":
                B["seen"] = {**B.get("seen", {}), **{str(int(n)): int(r) for n, r in v["seen"].items()}}  # (two open tabs do not undo each other)
                return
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
            if v.get("pick") is not None:
                if x.get("answer"):
                    raise ValueError("answered already")
                if int(v["pick"]) < 0:
                    raise ValueError("no such option")
                x["answer"] = x["options"][int(v["pick"])][0]
                text = f"Chọn: {x['answer']}" + (f". {text}" if text else "")
            if v.get("undo"):  # (whoever has read the choice reads this too)
                if not x.get("answer") or x["state"] == "done":
                    raise ValueError("nothing to take back")
                text = f"Bỏ chọn: {x.pop('answer')}. Đang chọn lại, khoan làm theo."
            if v.get("task"):
                if x["role"] != "TALK":
                    raise ValueError("a task already")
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
        return f"http://127.0.0.1:{p}/"
