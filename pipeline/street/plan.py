"""list: what can be built. claim: take one cluster by a draft PR. submit: turn it into a PR for review."""
import datetime as dt
import json
import math
import re
import shutil
import subprocess
from collections import Counter
from pathlib import Path

from .. import say as words
from ..say import say
from . import rules
from .check import DATA, ROOT

HERE = Path(__file__).parent
STALE = 3  # days without a push
TITLE = r"\[street\] ([a-z]{2,5}-[0-9]{2,3}-[0-9]{2,3})\b.*"
MIN_100M = 34  # machine minutes for 100 m with round photos (one street, shared Mac)


def clusters():
    return json.loads((HERE / "clusters.json").read_text())["clusters"]


def state():
    f = ROOT / DATA / "state.json"
    return json.loads(f.read_text()) if f.exists() else {}


def gh(*a, check=True):
    return subprocess.run(["gh", *a], cwd=ROOT, capture_output=True, text=True, check=check).stdout


def claims(L, now=None, title=TITLE, days=STALE):
    """open PRs [{number, title, isDraft, commits:[{committedDate}]}] -> {cluster: (number, days since the last push, stale)}; on a tie the lowest number wins.
    Models are claimed by the same rule (pipeline/model_claim.py): title says what is claimed, days how long it holds without a push."""
    now = now or dt.datetime.now(dt.timezone.utc)
    R = {}
    for p in sorted(L, key=lambda p: p["number"]):
        m = re.fullmatch(title, p["title"])
        if m and m[1] in R and R[m[1]][2]:
            del R[m[1]]  # the older one is stale: the next in line holds it
        if m and m[1] not in R:
            D = [dt.datetime.fromisoformat(c["committedDate"].replace("Z", "+00:00")) for c in p["commits"]]
            D = [d for d in D if d < now + dt.timedelta(hours=1)]  # (a day still to come would hold it for ever)
            old = (now - max(D)).total_seconds() / 86400 if D else math.inf
            R[m[1]] = (p["number"], round(old, 1), bool(p["isDraft"]) and old > days)
    return R


def open_claims(title=TITLE, days=STALE, only=None):
    """The open claims, or only that of one thing; None: nobody is signed in to GitHub."""
    if not shutil.which("gh"):
        return None
    try:
        L = [p for p in json.loads(gh("pr", "list", "--state", "open", "--limit", "1000", "--json", "number,title,isDraft")) if (m := re.fullmatch(title, p["title"])) and only in (None, m[1])]
        return claims([{**p, **json.loads(gh("pr", "view", str(p["number"]), "--json", "commits"))} for p in L], title=title, days=days)
    except (subprocess.CalledProcessError, ValueError):
        return None


def mine(n):
    """Is this draft one's own? (a claim whose answer got lost, or typed twice)"""
    return gh("pr", "view", str(n), "--json", "author", "-q", ".author.login").strip() == gh("api", "user", "-q", ".login").strip()


def rows():
    S = state()
    for c in clusters():
        done = sum(x["m"] for x in c["stretches"] if S.get(x["id"], {}).get("state", "none") not in ("none", "map", "inferred"))
        yield c, done, sum(x["m"] for x in c["stretches"] if rules.measurable(x))


def show(a, first=False):
    from ..model_gate import shut
    what, no = a[0] if a else "", shut()
    if what == "entity" and no:
        print(say(no, "Models are not open yet: the sample models are still to be approved."))
        return 0
    if what not in ("street", "area", "entity"):
        print(say("Bạn muốn dựng gì?\n  một con phố:   python3 -m pipeline street list street \"một phần của tên\"\n  cả một khu:    python3 -m pipeline street list area\n  một mẫu vật:   " + (no or "python3 -m pipeline catalogue free \"tên\"") + "\n  mẫu tập trước: python3 tools/blender/example_post.py (vài phút, không cần tài khoản)",
                  "What do you want to build?\n  street   one street in one area:   street list street [part of the name]\n  area     all streets of one area:  street list area\n  entity   a missing part or model:  " + ("not open yet" if no else "street list entity, or python3 -m pipeline catalogue free NAME") + "\n  the practice piece first: python3 tools/blender/example_post.py (minutes, no account)"))
        return 0
    if what == "entity":
        f = ROOT / DATA / "needs.json"
        N = [n for n in (json.loads(f.read_text()) if f.exists() else []) if not n.get("done")]
        for n in N:
            print(f"  {n['id']:24} {n['kind']:12} {n['size_m']} m  wanted by {n['wanted_by']}: {n['why']}")
        print("Models follow the pack rules in docs/ARCHITECTURE.md (a kit pack) and tools/blender/README.md." if N else "No measured street waits for a part or model at the moment.")
        print("Models that exist but do not meet the standard yet: uv run python -m pipeline.model_standard --class thing (or vehicle, plant, house, animal, person).\n"
              "They are read from the game's own files; on a new computer these are fetched first: python3 tools/store.py pull --web (it says how large before it begins).\n"
              "A small worked example without any download: python3 tools/blender/example_post.py")
        return 0
    C = open_claims()
    if C is None:
        print(say("(GitHub không trả lời, vì gh chưa đăng nhập hay không có mạng: chưa biết khu nào đang có người giữ)", "(no answer from GitHub (gh not signed in, or `origin` is not on GitHub): who holds what is not known)"))
    q = " ".join(a[1:]).lower()
    print(say(f"{'khu':11}{'mét':>7}{'ảnh 360':>9}{'chỉ bản đồ':>12}{'xong':>7}{'giờ':>7}  ai giữ, các phố dài nhất", f"{'area':11}{'metres':>7}{'round':>9}{'map only':>12}{'done':>7}{'hours':>7}  held by, longest streets"))
    notes = json.loads((HERE / "notes.json").read_text())["areas"]
    R = list(rows())
    for c, done, can in [r for r in R if r[2] > r[1]][:5] if first else R:
        M = Counter()
        for x in c["stretches"]:
            M[x["name"]] += x["m"]
        N = [n for n, _ in M.most_common() if n]
        if what == "street":
            N = [n for n in N if q in n.lower()]
            if not N:
                continue
        h = (C or {}).get(c["id"])
        held = f"#{h[0]}" + (say(f", quá hạn {h[1]:.0f} ngày: nhận được", f", stale {h[1]:.0f} days: free") if h[2] else "") if h else ""
        print(f"{c['id']:11}{c['m']:7.0f}{c['round']:9.0f}{c['m'] - can:12.0f}{done:7.0f}{max(0, can - done) / 100 * MIN_100M / 60:7.1f}  {held}" + "  " + ", ".join(N if what == "street" else N[:3]) + (say("  (có ghi chú)", "  (notes)") if c["id"] in notes else ""))
    if first:
        print(say(f"Đây là {min(5, len(R))} khu đầu trong {len(R)} khu, theo số; không khu nào cần hơn khu nào. Tất cả: python3 -m pipeline street list area. Tìm theo tên phố: python3 -m pipeline street list street \"tên\".",
                  f"These are the first {min(5, len(R))} of {len(R)} areas, by number; none is wanted more than another. All of them: street list area. One street by its name: street list street NAME."))
    print(say("có ghi chú: đã có người làm dở ở đây; lệnh nhận khu sẽ kể lại những gì đã biết.", "(notes): somebody has begun here; `claim` and `measure` print what is known, all of it: pipeline/street/notes.json."))
    print(say("ảnh 360: số mét có ảnh tròn. chỉ bản đồ: số mét chưa đủ ảnh tròn, game vẽ theo bản đồ và ghi là suy ra, hiện chưa đo được. giờ: thời gian máy chạy; đọc bằng mắt tính thêm.",
              "round: metres with 360-degree photos. map only: metres in streets without enough of them; they are drawn from the map, marked inferred, and nobody measures them now. hours: machine time, one computer; reading by eye comes on top."))
    return 0


def known(cid):
    """What earlier work left for the next builder of this area."""
    for n in json.loads((HERE / "notes.json").read_text())["areas"].get(cid, []):
        print(f"  {n['street']}, as of {n['date']}\n    done: {n['done']}\n    next: {n['next']}")


def claim(a):
    if not a:
        print("street claim AREA [--person-agreed]")
        return 2
    cid = a[0]
    c = next((c for c in clusters() if c["id"] == cid), None)
    if not c:
        print(f"{cid} is not on the list. A place that is not there yet: python3 -m pipeline street area CITY LAT LON shows what can be measured round it; a main developer puts it on the list.")
        return 2
    if not any(rules.measurable(s) for s in c["stretches"]):
        print(f"{cid} has no street with enough 360-degree photos: it stays map only. Choose another.")
        return 1
    old = rules.newest()
    if old:
        print(old)
        return 2
    C = open_claims()
    if C is None:
        print(words.signed_in())
        return 2
    if cid in C and not C[cid][2]:
        print(words.held(cid, C[cid][0], own := mine(C[cid][0])))
        return int(not own)
    if (ROOT / DATA / cid / "approved.json").exists():
        print(say(f"{cid} đã xong, hãy chọn khu khác.", f"{cid} is finished"))
        return 1
    known(cid)
    from ..catalogue import closed
    if no := closed():
        print(no)
        return 2
    if "--person-agreed" not in a:
        print(words.publishes(f"street/{cid}", f"[street] {cid}", STALE))
        return 3
    if git_dirty():
        print(words.dirty())
        return 2
    b = f"street/{cid}"
    f = ROOT / DATA / cid / "claim.json"
    run("git", "fetch", "-q", main_remote(), "main")
    branch(b)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(dict(cluster=cid, since=dt.date.today().isoformat())) + "\n")
    run("git", "add", str(f))
    commit(f"street: claim {cid}")
    remote, head = where(b)
    run("git", "push", "-u", remote, b)
    run("gh", "pr", "create", "--draft", "--base", "main", "--head", head, "--title", f"[street] {cid}", "--body", "Claim. Data follows on this branch. Lowest number holds the area; free again after 3 days without a push.")
    mine = open_claims().get(cid)
    n = int(gh("pr", "view", "--json", "number", "-q", ".number"))
    if mine and mine[0] != n:
        print(say(f"Bài #{mine[0]} đã nhận trước. Bạn đồng ý thì đóng bài của mình: gh pr close {n}", f"#{mine[0]} was first. Close yours (ask the person): gh pr close {n}"))
        return 1
    print(say(f"Bạn đã nhận {cid}: bài #{n}. Gửi ít nhất {STALE} ngày một lần bằng git push.", f"{cid} is yours: #{n}. Push at least every {STALE} days."))
    return 0


def branch(b):
    """Onto the branch of a claim, new from what was fetched; one that stopped half way (no net, no push) goes on where it was."""
    old = subprocess.run(["git", "rev-parse", "-q", "--verify", f"refs/heads/{b}"], cwd=ROOT, capture_output=True).returncode == 0
    run("git", "switch", b) if old else run("git", "switch", "-c", b, "FETCH_HEAD")


def commit(m):
    if subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=ROOT).returncode:
        run("git", "commit", "-sqm", m)


def where(b):
    """People of this repository push here, everybody else to a fork of their own (made on the first claim)."""
    if gh("repo", "view", "--json", "viewerPermission", "-q", ".viewerPermission").strip() in ("WRITE", "MAINTAIN", "ADMIN"):
        return "origin", b
    if "fork" not in run("git", "remote").split():
        run("gh", "repo", "fork", "--remote", "--remote-name", "fork")
    return "fork", gh("api", "user", "-q", ".login").strip() + ":" + b


def main_remote():
    """The remote that points at the project itself (in a fork: upstream)."""
    R = dict(re.findall(r"^(\S+)\t(\S+) \(fetch\)", subprocess.run(["git", "remote", "-v"], cwd=ROOT, capture_output=True, text=True).stdout, re.M))
    return "upstream" if "upstream" in R else "origin"


def git_dirty():
    return bool(subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], cwd=ROOT, capture_output=True, text=True).stdout.strip())


def run(*a):
    r = subprocess.run(a, cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(say("Dừng giữa chừng, chưa xong. Phần đã làm nằm yên trong nhánh của việc này trên máy bạn: chữa chỗ dưới đây (thường là mạng, hay đăng nhập GitHub: gh auth status), rồi gõ lại đúng lệnh vừa rồi, nó đi tiếp.\n  Lệnh dừng: ",
                             "Stopped half way. What was done stays in this work's branch on your computer: mend what is named below (mostly the net or the GitHub login: gh auth status), then type the same command again, it goes on.\n  stopped: ") + f"{' '.join(a[:3])}: {r.stderr.strip()[-300:]}")
    return r.stdout


def submit(a):
    from .check import main as check
    if not a:
        print("street submit AREA [--person-agreed]")
        return 2
    if check([a[0]]):
        print(say("Chưa gửi: sửa các chỗ ở trên trước đã.", "Not sent: put the points above right first."))
        return 1
    if "--person-agreed" not in a:
        print(say(f"Lệnh này gửi số liệu của {a[0]} lên GitHub dưới tên bạn và xin người xem lại. Đồng ý thì gõ lại, thêm --person-agreed. Trợ lý: hãy hỏi người dùng.", f"This pushes the data of {a[0]} under the person's name and asks for a review. Ask the person, then run it again with --person-agreed."))
        return 3
    run("git", "add", DATA + a[0])
    if run("git", "diff", "--cached", "--name-only").strip():
        run("git", "commit", "-sqm", f"street: data of {a[0]}")
    run("git", "push")
    run("gh", "pr", "ready")
    print(say("Đã gửi. Người phát triển chính xem ảnh chứng, và chỉ họ mới nói là đạt.", "Sent. A maintainer looks at the proof pictures and alone says 'approved'."))
    return 0
