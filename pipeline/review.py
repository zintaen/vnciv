"""Contributions from outside (docs/agents/BUILD.md), for the person who judges them: which are open, a table of what is met, pictures before and after.

    python3 -m pipeline.review            the open ones
    python3 -m pipeline.review N          one of them with its table

"Nhận" and "Yêu cầu sửa" are buttons of HQ and nothing else: no command here says yes, so that no agent does it for the person. HQ asks through /dev-api/
(pipeline/devapi.py): contributions(), contribution(n), picture(n, sha, f), act(j, level). A contribution's files are only read, as git objects; a model's recipe
runs in tools/review_box.py alone. Every text that comes from outside is one line without hidden characters, and stays a stranger's words.

Kept in HQ's folder: contributions.json, the last answer of GitHub, and contributions/N-SHA/, the pictures. With VNCIV_PROGRESS set (a trial board)
contributions.json there is all there is: rows of the shape contribution() gives; GitHub is not asked and nothing is sent."""
import datetime as dt
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import model_gate, rights
from .model_claim import TITLE as MODEL
from .model_claim import YES, agreed
from .street.plan import TITLE as STREET

ROOT, REPO = rights.ROOT, rights.REPO
LOCK, ACT = threading.RLock(), threading.Lock()  # the file; one decision at a time
SAY = {"claimed": "Đang giữ chỗ, chưa gửi", "checking": "GitHub đang kiểm tra", "building": "Đang chụp hình", "ready": "Chờ người duyệt", "wrong": "Còn chỗ phải sửa", "asked": "Đã yêu cầu sửa, chờ người gửi",
       "accepted": "Đã nhận, chờ GitHub kiểm tra lần cuối"}
EYE = {"street": ["Nhà, cây, đèn, biển đứng đúng chỗ như ngoài đời", "Không có gì xuyên qua nhau", "Không thiếu chi tiết nào thấy được trong ảnh nguồn", "Ngày và đêm nhìn hợp với các phố bên cạnh", "Nguồn và giấy phép đúng như người gửi khai", "Không nhận ra được một người, một biển số hay một số điện thoại nào"],
       "model": ["Hình dáng giống thật, nhìn từ xa vẫn nhận ra", "Bản mới tốt hơn bản cũ (nếu có bản cũ)", "Không thiếu chi tiết nào, không có mặt thủng hay mảng nhấp nháy", "Ngày và đêm màu sắc hợp với các mẫu khác", "Nguồn và giấy phép đúng như người gửi khai, không phải mẫu chép của người khác", "Không giống một người có thật, không có tên, số hay biển số thật"]}
VIEWS = {"near": "gần", "far": "xa", "day": "ngày", "night": "đêm", "front corner": "góc trước", "back corner": "góc sau", "side": "bên hông", "front": "phía trước", "other side": "bên kia", "parked": "bản đỗ", "front left": "trước trái", "front right": "trước phải", "back left": "sau trái", "back right": "sau phải"}
FIELDS = "number,title,author,isDraft,headRefOid,updatedAt,isCrossRepository,statusCheckRollup,reviews,autoMergeRequest"
NEAR = 20  # metres a street's axis may leave the map's
ACCEPT = "Gộp vào bản đang làm, ra mắt cùng bản tiếp theo"  # the words at the button: true only while main is not published by itself (waits())
DETAIL = ("accept", "shut", "table", "eye", "pairs", "log", "pictures", "agree")
clean = lambda s, n=300: rights.clean(" ".join(str(s or "").split()))[:n]  # noqa: E731


class No(ValueError):
    """a sentence for the person"""


def trial():
    return bool(os.environ.get("VNCIV_PROGRESS"))


def home():
    from .progress import home
    return home()


def last():
    try:
        d = json.loads((home() / "contributions.json").read_text(encoding="utf-8"))
        return d if isinstance(d.get("rows"), list) else {"at": None, "rows": []}
    except (OSError, ValueError, AttributeError):
        return {"at": None, "rows": []}


def keep(change):
    """change(what is kept) -> what is kept from now on"""
    with LOCK:
        f, d = home() / "contributions.json", change(last())
        f.parent.mkdir(parents=True, exist_ok=True)
        f.with_suffix(".part").write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
        f.with_suffix(".part").replace(f)
        return d


def mark(n, **kw):
    keep(lambda d: {**d, "rows": [{**x, **kw} if x["n"] == n else x for x in d["rows"]]})


def run(*a, seconds=60, cwd=ROOT, **kw):
    env = {k: v for k, v in os.environ.items() if k != "GITHUB_STEP_SUMMARY"}
    return subprocess.run(a, cwd=cwd, capture_output=True, text=True, errors="replace", timeout=seconds, env=env, **kw)


def lines(*a, cwd=ROOT):
    """What git answers, line by line; a git that fails is never taken for nothing wrong"""
    r = run("git", *a, cwd=cwd)
    if r.returncode:
        raise No("git không đọc được bài gửi: " + clean(r.stderr, 160))
    return r.stdout.splitlines()


def gh(*a, seconds=60, body=None):
    """GitHub's answer; No with a sentence when it gives none"""
    try:
        r = run("gh", *a, *(["--input", "-"] if body is not None else []), seconds=seconds, input=None if body is None else json.dumps(body))
    except FileNotFoundError:
        raise No("Máy này chưa có chương trình gh của GitHub.") from None
    except subprocess.TimeoutExpired:
        raise No("GitHub không trả lời, hãy thử lại sau ít phút.") from None
    if r.returncode:
        raise No("GitHub không nhận: " + clean(r.stderr or r.stdout, 200))
    return r.stdout


def api(path, method="GET", **body):
    t = gh("api", "-X", method, f"repos/{REPO}/{path}", **({"body": body} if body else {}))
    return json.loads(t) if t.strip() else {}


def named(title):
    """(kind, what) by its title, as the gate reads it"""
    for k, t in (("street", STREET), ("model", MODEL)):
        if m := re.fullmatch(t, title):
            return k, m[1]
    return "other", ""


def checks(roll):
    """{name: (conclusion, "" while it runs; the run's number)} of the workflow Street data"""
    R = {}
    for c in roll or []:
        if c.get("workflowName") == "Street data" and c.get("name") in ("street data", "street pictures"):
            m = re.search(r"/actions/runs/([0-9]+)", c.get("detailsUrl") or "")
            R[c["name"]] = (c.get("conclusion") or "" if c.get("status") == "COMPLETED" else "", m and m[1])
    return R


def state(p, kind):
    c = checks(p.get("statusCheckRollup"))
    data, pics = c.get("street data", ("", None))[0], c.get("street pictures", ("", None))[0]
    if any(r.get("state") == "CHANGES_REQUESTED" and (r.get("commit") or {}).get("oid") in (None, p["headRefOid"]) for r in p.get("reviews") or []):
        return "asked"
    if p.get("autoMergeRequest"):
        return "accepted"
    if kind == "other" or data and data != "SUCCESS":
        return "wrong"
    if p["isDraft"]:
        return "claimed"
    if not data:
        return "checking"
    return "building" if kind == "street" and not pics else "ready"


def row(p):
    kind, what = named(p["title"])
    s, n = state(p, kind), int(p["number"])
    at = dt.datetime.fromisoformat(p["updatedAt"].replace("Z", "+00:00"))
    return dict(n=n, kind=kind, what=what, title=clean(p["title"], 160), who=clean((p.get("author") or {}).get("login"), 60), url=f"https://github.com/{REPO}/pull/{n}", draft=bool(p["isDraft"]), sha=p["headRefOid"],
                days=max(0, (dt.datetime.now(dt.timezone.utc) - at).days), state=s, words=SAY[s] if kind != "other" else "Không phải bài BUILD: tên phải bắt đầu bằng [street] hoặc [model]")


def contributions(fresh=False):
    """{at: when GitHub was asked last or null, rows, error, trial}: at once from the last answer, or asked anew"""
    error = ""
    if fresh and not trial():
        try:
            L = json.loads(gh("pr", "list", "--repo", REPO, "--state", "open", "--limit", "200", "--json", FIELDS))
            R = [row(p) for p in L if p.get("isCrossRepository") or named(p["title"])[0] != "other"]
            keep(lambda _: {"at": int(time.time()), "rows": R})
        except No as e:
            error = str(e)
    d = last()
    return {"at": d["at"], "rows": [{k: v for k, v in r.items() if k not in DETAIL} for r in d["rows"]], "error": error, "trial": trial()}


def place(n, sha):
    if not re.fullmatch(r"[0-9a-f]{40}", str(sha)):
        raise No("Không rõ bản nào.")
    return home() / "contributions" / f"{int(n)}-{sha[:12]}"


def fetch(n, sha):
    """The contribution and main as git objects -> main's commit. Nothing is checked out."""
    r = run("git", "fetch", "-q", "--no-tags", "--force", f"https://github.com/{REPO}", f"refs/pull/{n}/head:refs/review/{n}", "refs/heads/main:refs/review/main", seconds=300)
    if r.returncode:
        raise No("Không tải được bài gửi từ GitHub: " + clean(r.stderr, 160))
    if run("git", "rev-parse", f"refs/review/{n}").stdout.strip() != sha:
        raise No("Người gửi vừa đẩy bản mới, hãy mở lại.")
    return run("git", "rev-parse", "refs/review/main").stdout.strip()


def blob(sha, path, most, cwd=ROOT):
    """a file of a commit; too large: as many bytes as say so, unread; None: not there"""
    r = run("git", "cat-file", "-s", f"{sha}:{path}", cwd=cwd)
    if r.returncode:
        return None
    return b" " * (most + 1) if int(r.stdout) > most else subprocess.run(["git", "show", f"{sha}:{path}"], cwd=cwd, capture_output=True, check=True).stdout


def signed(base, head, cwd=ROOT):
    """Is every commit signed off by who made it? (street/check.py asks it too)"""
    L = lines("log", "--no-merges", "--format=%ae%x1f%ce%x1f%(trailers:key=Signed-off-by,valueonly,separator=%x2C)", f"{base}..{head}", cwd=cwd)
    return all(any(f"<{q}>" in s for q in (a, c) if q) for a, c, s in (x.split("\x1f", 2) for x in L if x))


def recipes(base, head):
    F = lines("diff", "--name-only", f"{base}...{head}")
    return sorted({f.split("/")[3] for f in F if re.fullmatch(r"tools/blender/recipes/[a-z][a-z0-9_]{2,63}/[^/]+", f)})


def astray(area, D):
    """How far, in metres, a street's axis leaves the streets of its name in the project's list of the area. The map itself is some metres off: what is finer than NEAR
    is for `street place` and for eyes; this finds the street laid beside its place or handed in for another area."""
    from .street.measure.metres import scale
    from .street.place import seg
    from .street.plan import clusters
    x0, y0 = D["axis"][0]
    kx, ky = scale(y0)
    m = lambda p: ((p[0] - x0) * kx, (p[1] - y0) * ky)  # noqa: E731
    fold = lambda s: str(s or "").strip().lower()  # noqa: E731
    L = [[m(p) for p in (s["ends"][0], *s["via"], s["ends"][1])] for c in clusters() if c["id"] == area for s in c["stretches"] if fold(s["name"]) == fold(D["name"])]
    return max(min((seg(m(p), a, b)[0] for l in L for a, b in zip(l, l[1:])), default=float("inf")) for p in D["axis"])


def places(base, head, cwd=ROOT):
    """A sentence for each changed street that does not lie where the area's list has it"""
    E = []
    for f in lines("diff", "--name-only", "--diff-filter=d", f"{base}...{head}", cwd=cwd):
        if not (m := re.fullmatch(rights.AREA, f)) or not f.endswith(".json") or Path(f).name in ("claim.json", "entry.json", "reread.json", "built.json"):
            continue
        try:
            far = astray(m[1], json.loads(blob(head, f, 3_000_000, cwd)))
        except (ValueError, KeyError, TypeError, IndexError, AttributeError):
            far = float("nan")
        if not far <= NEAR:
            E.append(f"{Path(f).name}: " + ("không đọc được trục đường" if far != far else f"khu {m[1]} không có đường tên này" if far == float("inf") else f"trục lệch {far:.0f} m so với bản đồ"))
    return E


def gate(base, head, title, login, association, labels, draft):
    """([{t, ok, why}], what the checkers said): the project's own code over the contribution's files"""
    T, log = [], []

    def ask(t, *a):
        r = run(sys.executable, *a, seconds=300)
        said = "\n".join(clean(x, 500) for x in (r.stdout + r.stderr).splitlines()[:300])
        log.append(said)
        n = len(re.findall(r"^NO ", said, re.M))
        T.append(dict(t=t, ok=r.returncode == 0, why="" if r.returncode == 0 else f"{n or 'có'} chỗ phải sửa, xem chi tiết"))
    kind, _ = named(title)
    F = [f for _, _, f in rights.changes(base, head) if not rights.MAY.fullmatch(f)]  # (whoever sent it: a main developer's yes here reaches these two folders and nothing else, HQ 255)
    T.append(dict(t="Chỉ có dữ liệu phố đã đo hoặc công thức dựng mẫu", ok=not F, why=clean(f"{len(F)} tệp khác: " + ", ".join(F[:3])) if F else ""))
    ask("Chỉ có những tệp người ngoài được gửi", "-I", "pipeline/rights.py", "--ci", base, head, login, association)
    if kind == "other":
        return [*T, dict(t="Tên bài đúng mẫu [street] hoặc [model]", ok=False, why="không nhận ra bài này gửi gì")], "\n".join(log)
    ask("Dữ liệu phố đúng chuẩn" if kind == "street" else "Tên và quyền dựng mẫu này đúng luật", "-m", "pipeline.street.check", "--ci", base, head, ",".join(["none", *labels]), "true" if draft else "false", title)
    if kind == "street":
        E = places(base, head)
        T.append(dict(t="Phố nằm đúng chỗ, đúng khu đã nhận", ok=not E, why=clean("; ".join(E[:4]))))
    if kind == "model":
        N = recipes(base, head)
        for n in N[:3]:
            E = model_gate.problems({f: b for f, most in model_gate.MOST.items() if (b := blob(head, f"{model_gate.FOLDER}{n}/{f}", most)) is not None})
            log += ["NO " + clean(e) for e in E]
            T.append(dict(t="Công thức và bảng số đo đủ, có nguồn, không có thứ lạ", ok=not E, why=clean("; ".join(E[:4]) + ("; ..." if len(E) > 4 else ""), 600)))
            if "__r" in n:
                A = agreed(n, labels)
                T.append(dict(t="Mẫu có sẵn đã được đồng ý cho làm lại", ok=not A, why="chưa ai đồng ý" if A else ""))
        if not N:
            T.append(dict(t="Có công thức dựng mẫu", ok=False, why="bài chưa có tệp nào của mẫu"))
        ok = signed(base, head)
        T.append(dict(t="Người gửi đã ký mọi lần sửa", ok=ok, why="" if ok else "thiếu dòng Signed-off-by (git commit -s)"))
    return T, "\n".join(log)


def vi(view):
    return ", ".join(VIEWS.get(w.strip(), w.strip()) for w in re.sub(r"^(\d) (near|far) (day|night)$", r"chỗ \1, \2, \3", view).split(","))


def shots(d, n, sha):
    """The pictures that lie in d, of a street or a model -> (pairs, rows of the table)"""
    P = json.loads((d / "pairs.json").read_text(encoding="utf-8"))
    addr = lambda f: f"/dev-api/contribution-pic?n={n}&sha={sha}&f={f}"  # noqa: E731
    ok = [p for p in P["pairs"] if picture(n, sha, p.get("file"))]
    L = [dict(t=clean((f"{p['street']}, " if p.get("street") else "") + vi(p["view"]), 160), img=addr(p["file"])) for p in ok]
    L += [dict(t=clean(o["view"], 400), img=addr(o["file"])) for o in P.get("outlines", []) if picture(n, sha, o.get("file"))]
    T = [dict(t=clean(t, 400), ok=bool(good), why="") for good, t in P.get("said", [])]
    return L, [*T, dict(t="Hình chụp đủ và trang không báo lỗi", ok=bool(ok) and len(ok) == len(P["pairs"]) and not P["bad"], why=clean("; ".join(P["bad"][:3])))]


def pictures(p, kind, d):
    """(none | making | ready | failed, why). A street's come from GitHub's run of main's own workflow for this very commit; a model's from the sandbox."""
    if kind == "model":
        s = json.loads((d / "state.json").read_text(encoding="utf-8")) if (d / "state.json").exists() else {}
        if s.get("state") == "making" and time.time() - s.get("at", 0) > 5400:
            return "failed", "Dựng thử dừng giữa chừng."
        return s.get("state", "none"), s.get("words", "")
    if (d / "pics/pairs.json").exists():
        return "ready", ""
    done, number = checks(p.get("statusCheckRollup")).get("street pictures", (None, None))
    if done is None or done == "SKIPPED":
        return "none", "GitHub chụp khi người gửi báo đã xong"
    if done == "":
        return "making", ""
    r = api(f"actions/runs/{number}")
    if r.get("event") != "pull_request_target" or not str(r.get("path", "")).startswith(".github/workflows/street.yml"):  # (a workflow of the same name could come with the contribution)
        return "failed", "hình không phải do quy trình của dự án chụp"
    try:
        gh("run", "download", number, "--repo", REPO, "-n", "street-pictures", "-D", str(d / "pics"), seconds=300)
    except No as e:
        return "failed", str(e)
    return ("ready", "") if (d / "pics/pairs.json").exists() else ("failed", "trong gói hình không có hình nào")


def contribution(n):
    n = int(n)
    if trial():
        r = next((r for r in last()["rows"] if r["n"] == n), None)
        if not r:
            raise No("Không có bài này.")
        return {"table": [], "eye": EYE.get(r["kind"], []), "pairs": [], "pictures": "none", "log": "", "agree": False, "accept": ACCEPT, "shut": "", "trial": True, **r}
    q = api(f"pulls/{n}")
    p = json.loads(gh("pr", "view", str(n), "--repo", REPO, "--json", FIELDS))
    if q["state"] != "open":
        raise No("Bài này đã đóng.")
    r, sha = row(p), p["headRefOid"]
    labels = [x["name"] for x in q["labels"] if re.fullmatch(r"[\w -]{1,50}", x["name"])]
    base = fetch(n, sha)
    T, log = gate(base, sha, p["title"], q["user"]["login"], q["author_association"], labels, p["isDraft"])
    L, pics = [], "none"
    if r["kind"] != "other":
        h = run(sys.executable, "-m", "pipeline.model_claim", "--holder", p["title"], seconds=120).stdout.strip()
        T.insert(1, dict(t="Người này nhận việc trước", ok=h == str(n) if h.isdigit() else None, why="" if h == str(n) else f"bài #{h} nhận trước" if h.isdigit() else "GitHub chưa trả lời"))
        c = checks(p.get("statusCheckRollup")).get("street data", ("", None))[0]
        T.append(dict(t="Cổng kiểm tra trên GitHub xanh cho đúng bản này", ok=c == "SUCCESS" if c else None, why="" if c == "SUCCESS" else "đỏ" if c else "đang chạy"))
        d = place(n, sha)
        pics, why = pictures(p, r["kind"], d)
        if pics == "ready":
            L, more = shots(d / "pics", n, sha)
            T += more
        else:
            T.append(dict(t="Có hình để xem", ok=False if pics == "failed" else None, why=why or {"making": "đang chụp"}.get(pics, "chưa có")))
        if r["draft"]:
            T.append(dict(t="Người gửi báo đã làm xong", ok=None, why="bài còn là bản nháp giữ chỗ"))
    if r["state"] == "ready" and any(t["ok"] is False for t in T):
        r |= {"state": "wrong", "words": SAY["wrong"]}
    mark(n, state=r["state"], words=r["words"], sha=sha, draft=r["draft"])
    return {**r, "table": T, "eye": EYE.get(r["kind"], []), "pairs": L, "pictures": pics, "log": log[-20000:], "trial": False, "accept": ACCEPT, "shut": "" if waits() else "Chưa mở nút nhận: lúc này gộp vào main là lên trang công khai ngay. Nút mở khi trang chỉ ra bản mới theo thẻ phiên bản.",
            "agree": any("cho làm lại" in t["t"] and not t["ok"] for t in T)}


def picture(n, sha, f):
    """the path of one picture, or None"""
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,99}\.(?:jpg|png)", str(f)):
        return None
    p = place(n, sha) / "pics" / f
    return p if p.is_file() and not p.is_symlink() else None


def waits(root=ROOT, ref="refs/review/main"):
    """Does main wait for a release? A version that is online is closed: what is taken in now may not reach the public site by itself. Read from main's own pages.yml:
    both hosts are published for a version's tag only (tests/test_publish.py)."""
    y = subprocess.run(["git", "show", f"{ref}:.github/workflows/pages.yml"], cwd=root, capture_output=True, text=True).stdout
    return len(re.findall(r"^\s+if: .*github\.ref_type == 'tag'", y, re.M)) >= 2


def ripe(r, eye):
    """raises No unless everything is met and the person has ticked every line"""
    if r["shut"]:
        raise No(r["shut"])
    if bad := [t["t"] for t in r["table"] if t["ok"] is not True]:
        raise No("Chưa nhận được, còn: " + "; ".join(bad[:4]) + ".")
    if r["draft"] or r["state"] != "ready":
        raise No("Bài này chưa tới lượt duyệt: " + r["words"] + ".")
    if not r["table"] or not r["eye"] or not r["pairs"] or not isinstance(eye, list) or len(eye) != len(r["eye"]) or not all(x is True for x in eye):
        raise No("Hãy xem hình và đánh dấu đủ các dòng.")


def wish(j):
    """The person's words for GitHub, where everybody reads them"""
    t = str(j.get("words") or "").strip()
    if not 10 <= len(t) <= 4000:
        raise No("Hãy viết rõ cần sửa gì (từ 10 tới 4.000 chữ cái).")
    if any("số điện thoại" in e or "địa chỉ thư" in e for e in model_gate.words(t, "")):
        raise No("Lời này đăng công khai mà có số điện thoại hoặc địa chỉ thư. Hãy bỏ ra.")
    return re.sub(r"(?<![\w`])@(?=\w)", "@\u200b", t)  # (nobody is called by accident)


def act(j, level):
    """{n, sha, do, words, eye} of the person at the page -> {ok, words, undo}. level: owner, member or outside, as GitHub knows who is signed in here"""
    if level not in ("owner", "member"):
        raise No("Chỉ chủ dự án và người phát triển chính duyệt được bài gửi.")
    do, n = j.get("do"), int(j["n"])
    if do not in ("accept", "changes", "pictures", "agree", "undo"):
        raise No("Không có việc này.")
    with ACT:
        r = contribution(n)
        if r["sha"] != j.get("sha"):
            raise No("Người gửi đã đẩy bản mới sau khi bạn mở. Hãy xem lại bản mới.")
        if do == "accept":
            ripe(r, j.get("eye"))
        words = wish(j) if do == "changes" else ""
        if do in ("pictures", "agree") and r["kind"] != "model":
            raise No("Chỉ dùng cho mẫu đồ vật.")
        if trial():
            s = {"accept": "accepted", "changes": "asked", "undo": "ready"}.get(do, r["state"])
            mark(n, state=s, words=SAY[s])
            return {"ok": True, "words": "Bản thử: chưa gửi gì lên GitHub.", "undo": do in ("accept", "changes")}
        if do == "changes":
            say(n, r["sha"], "REQUEST_CHANGES", words)
            mark(n, state="asked", words=SAY["asked"])
            return {"ok": True, "words": "Đã đăng lời yêu cầu sửa lên GitHub dưới tên bạn.", "undo": True}
        if do == "agree":
            gh("pr", "edit", str(n), "--repo", REPO, "--add-label", YES)
            return {"ok": True, "words": "Đã đồng ý: người này được dựng lại mẫu, bản cũ vẫn giữ nguyên bên cạnh.", "undo": False}
        return {"accept": accept, "undo": undo, "pictures": build}[do](r)


def say(n, sha, event, body):
    api(f"pulls/{n}/reviews", "POST", commit_id=sha, event=event, body=body)


def accept(r):
    """The person's yes on GitHub for this commit, the project's tests allowed to run, and "merge when they are green". Never past a check: no --admin."""
    n, sha = r["n"], r["sha"]
    for w in api(f"actions/runs?head_sha={sha}&status=action_required&per_page=50").get("workflow_runs", []):
        api(f"actions/runs/{int(w['id'])}/approve", "POST")  # (GitHub holds back the tests of people from outside; that only data or one recipe is in here stands in the table)
    say(n, sha, "APPROVE", "Đã xem hình và bảng kiểm trong HQ, nhận bài này.")
    try:
        gh("pr", "merge", str(n), "--repo", REPO, "--squash", "--auto", "--match-head-commit", sha)
    except No as e:
        raise No(f"Đã ghi lời duyệt, nhưng chưa đặt được lệnh gộp. {e}") from None
    mark(n, state="accepted", words=SAY["accepted"])
    s = json.loads(gh("pr", "view", str(n), "--repo", REPO, "--json", "state,mergeStateStatus"))
    if s["state"] == "MERGED":
        return {"ok": True, "words": "Đã gộp vào bản đang làm. Bài ra mắt cùng bản tiếp theo, trang công khai chưa đổi.", "undo": False}
    return {"ok": True, "words": "Đã nhận. GitHub chạy nốt các kiểm tra rồi tự gộp vào bản đang làm. Trang công khai chưa đổi, bài ra mắt cùng bản tiếp theo." + (" Bài đang chậm hơn main: bấm \"Update branch\" trên GitHub, rồi mở lại và nhận lần nữa." if s["mergeStateStatus"] == "BEHIND" else ""), "undo": True}


def undo(r):
    """Takes back a yes that is not merged yet, or a wish for changes."""
    n = r["n"]
    if r["state"] == "accepted":
        gh("pr", "merge", str(n), "--repo", REPO, "--disable-auto")
    me = gh("api", "user", "-q", ".login").strip()
    for v in api(f"pulls/{n}/reviews?per_page=100"):
        if v["user"]["login"] == me and v["state"] in ("APPROVED", "CHANGES_REQUESTED"):
            api(f"pulls/{n}/reviews/{int(v['id'])}/dismissals", "PUT", message="Rút lại trong HQ.")
    return {"ok": True, "words": "Đã rút lại.", "undo": False}


def build(r):
    """Has the recipe built and pictured, apart from this program; contribution(n) tells how far it is."""
    if any(t["ok"] is False for t in r["table"] if not t["t"].startswith(("Có hình", "Cổng kiểm tra", "Hình chụp"))) and not r["pairs"]:
        raise No("Chưa dựng thử: các dòng ở trên phải đạt trước.")
    if r["pictures"] == "making":
        raise No("Đang dựng thử rồi.")
    N, d = recipes("refs/review/main", r["sha"]), place(r["n"], r["sha"])
    if len(N) != 1:
        raise No("Bài không có đúng một công thức.")
    (d / "in").mkdir(parents=True, exist_ok=True)
    for f, most in model_gate.MOST.items():
        (d / "in" / f).write_bytes(blob(r["sha"], f"{model_gate.FOLDER}{N[0]}/{f}", most) or b"")
    (d / "state.json").write_text(json.dumps(dict(state="making", words="", at=int(time.time()))))
    with open(d / "log.txt", "w") as o:
        subprocess.Popen(["uv", "run", "-q", "--no-project", "--with", "e2b", "python", str(ROOT / "tools/review_box.py"), str(d), N[0]], cwd=ROOT, stdout=o, stderr=o, stdin=subprocess.DEVNULL, start_new_session=True)
    return {"ok": True, "words": "Đang dựng thử trong hộp cát không có mạng. Mất vài phút tới nửa giờ.", "undo": False}


def main(a):
    try:
        if not a:
            d = contributions(fresh=True)
            print(d["error"] or f"{len(d['rows'])} bài đang mở")
            for r in d["rows"]:
                print(f"  #{r['n']} [{r['words']}] {r['title']} ({r['who']})")
            return bool(d["error"])
        if len(a) != 1 or not a[0].isdigit():
            print(__doc__)
            return 2
        r = contribution(int(a[0]))
    except No as e:
        print(e)
        return 1
    print(f"#{r['n']} {r['title']} ({r['who']}): {r['words']}\n{r['url']}")
    for t in r["table"]:
        print(f"  {'đạt ' if t['ok'] else 'CHƯA' if t['ok'] is False else '... '} {t['t']}" + (f": {t['why']}" if t["why"] else ""))
    print(r["log"] + f"\nHình: {r['pictures']}, {len(r['pairs'])}")
    return any(t["ok"] is False for t in r["table"])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
