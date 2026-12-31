"""street setup            look only: what is there, what is missing, what it would install, how large, where
street setup --install   the same, then downloads and builds what is missing, after a yes typed by the person (--person-agreed: they said yes to you)
street setup --key       the person types their own free Mapillary key (nobody else, not the agent)
Runs again at any time and goes on where it stopped. Never uses sudo, never runs a script from the net."""
import getpass
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

from ..say import say

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
CONF = Path(os.environ.get("VNCIV_CONFIG", "~/.config/vnciv")).expanduser()
KEY = CONF / "mapillary_token"
WORK = Path(os.environ.get("VNCIV_STREET_WORK", ROOT / "data/interim/street")).expanduser()
MODELS = WORK / "models"
M = json.loads((HERE / "models.json").read_text())


def out(*a):
    try:
        return subprocess.run(a, capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        return None


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        while b := f.read(1 << 22):
            h.update(b)
    return h.hexdigest()


def have(f, full=False):
    """Size, and the checksum once; the result is kept beside the file."""
    p = MODELS / f["to"]
    if not p.is_file() or p.stat().st_size != f["bytes"]:
        return False
    ok = p.with_name(p.name + ".ok")
    if ok.exists() and ok.read_text() == f["sha256"] and not full:
        return True
    if sha(p) != f["sha256"]:
        return False
    ok.write_text(f["sha256"])
    return True


def key_state():
    if not KEY.exists() or not KEY.read_text().strip():
        return "missing"
    if os.name != "nt" and KEY.stat().st_mode & 0o077:
        return "open to others"
    return "ok"


def look():
    """[(name, ok, what it is needed for, how to get it, MB)]"""
    mac = sys.platform == "darwin" and platform.machine() == "arm64"
    cuda = bool((r := out("nvidia-smi", "-L")) and r.returncode == 0 and "GPU" in r.stdout)
    mem = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") if hasattr(os, "sysconf") else 0
    mem = mem / 2**30
    p = WORK
    while not p.exists():
        p = p.parent
    free = shutil.disk_usage(p).free / 2**30
    brew = say("bạn gõ: brew install ", "the person runs: brew install ") if sys.platform == "darwin" else say("bạn cài bằng trình cài gói của máy (Ubuntu: sudo apt install): ", "the person installs it with the system's own package tool: ")
    ll = out("llama-server", "--version")
    R = [("Python 3.12+", sys.version_info >= (3, 12), say("mọi việc", "everything"), say("tải ở python.org, hoặc gõ uv python install 3.13", "python.org or uv python install 3.13"), 0),
         ("git", bool(shutil.which("git")), say("mọi việc", "everything"), brew + "git", 0),
         ("uv", bool(shutil.which("uv")), say("mẫu vật và đo phố", "models and measuring"), brew + "uv" if sys.platform == "darwin" else say("bạn gõ: pipx install uv (chưa có pipx: sudo apt install pipx)", "the person runs: python3 -m pip install --user uv (says pip that this is not allowed: pipx install uv, or docs.astral.sh/uv)"), 40),
         (say("gh, đã đăng nhập", "gh, signed in"), bool(shutil.which("gh")) and bool((g := out("gh", "auth", "status")) and g.returncode == 0), say("nhận việc, gửi bài", "claim, submit"), brew + say("gh, rồi gõ: gh auth login", "gh, then in their own terminal: gh auth login"), 40),
         (say("chip đồ họa", "graphics chip"), mac or cuda, say("đo phố đủ nhanh", "measuring at a usable speed"), say("cần máy Mac chip M, hoặc Linux có card NVIDIA (chưa ai thử)", "a Mac with an M chip, or Linux with an NVIDIA card (not tried yet)"), 0),
         (say("bộ nhớ 16 GB", "16 GB memory"), mem >= 15.5, say("đo phố (dùng tới 6 GB một lúc)", "measuring (up to 6 GB at a time)"), say(f"máy này có {mem:.0f} GB", f"this machine has {mem:.0f} GB"), 0),
         (say("ổ đĩa trống 25 GB", "25 GB disk"), free >= 25, say("ảnh và máy nhận diện", "photos and models"), say(f"còn trống {free:.0f} GB ở {p}", f"{free:.0f} GB free at {p}"), 0),
         ("llama-server", bool(ll), say("đọc biển báo, biển hiệu", "reading signs and boards"), brew + say("llama.cpp (Linux: tải ở github.com/ggml-org/llama.cpp, mục Releases)", "llama.cpp (Linux: a release of github.com/ggml-org/llama.cpp)"), 60)]
    if sys.platform == "darwin":
        R += [("swiftc", bool(shutil.which("swiftc")), say("máy đọc chữ", "the text reader"), say("bạn gõ: xcode-select --install", "the person runs: xcode-select --install"), 1500),
              (say("máy đọc chữ đã dựng", "text reader built"), (WORK / "bin/ocr").exists(), say("đọc biển hiệu", "reading boards"), "INSTALL", 1)]
    else:
        R += [(say("máy đọc chữ", "text reader"), False, say("đọc biển hiệu", "reading boards"), say("chỉ có trên Mac: trên máy này tên biển hiệu do người đọc bằng mắt", "only on macOS: names on boards are then left to the eye"), 0)]
    miss = [f for f in M["files"] if not have(f)]
    R += [(say("máy nhận diện", "models"), not miss, say("tìm và đọc đồ vật trong ảnh", "finding and reading things"), "INSTALL", round(sum(f["bytes"] for f in miss) / 1e6)),
          (say("gói Python", "Python packages"), (WORK / "packages.ok").exists() and (WORK / "packages.ok").read_text() == " ".join(M["packages"]), say("đo phố", "measuring"), "INSTALL", M["packages_mb"]),
          (say("khóa Mapillary", "Mapillary key"), key_state() == "ok", say("tải ảnh phố", "photos"), {"missing": say("bạn: vào mapillary.com/dashboard/developers, đăng ký một ứng dụng (miễn phí, chỉ quyền 'read'), rồi tự gõ: python3 -m pipeline street setup --key", "the person: mapillary.com/dashboard/developers, register an application (free, only 'read'), then in their own terminal: python3 -m pipeline street setup --key"), "open to others": f"chmod 600 {KEY}"}.get(key_state(), ""), 0)]
    return R


def show(R):
    print(f"{platform.system()} {platform.machine()}; " + say(f"thư mục làm việc {WORK}; khóa và cài đặt ở {CONF}", f"work folder {WORK}; key and settings in {CONF}"))
    for n, ok, why, how, mb in R:
        print(f"  {'ok ' if ok else '-- '} {n:20} {say('để', 'for')} {why}" + ("" if ok else f"\n        {say('sẽ được cài vào thư mục làm việc', 'would be installed into the work folder') if how == 'INSTALL' else how}{say(f' (khoảng {mb} MB)', f' (about {mb} MB)') if mb else ''}"))
    bad = {n for n, ok, *_ in R if not ok}
    lacks = lambda *N: bool(bad & {say(*n) for n in N})
    can = [say("xem danh sách, kiểm bài", "list, check")]
    if not lacks(("gh, đã đăng nhập", "gh, signed in")):
        can.append(say("nhận việc, gửi bài", "claim, submit"))
    can.append(say("dựng mẫu vật", "make a model") + (say(", khi đã có uv", ", once uv is there") if lacks(("uv", "uv")) else ""))
    chip = ("chip đồ họa", "graphics chip")
    if not lacks(chip, ("uv", "uv"), ("máy nhận diện", "models"), ("gói Python", "Python packages"), ("khóa Mapillary", "Mapillary key"), ("llama-server", "llama-server"), ("bộ nhớ 16 GB", "16 GB memory"), ("ổ đĩa trống 25 GB", "25 GB disk")):
        can.append(say("đo phố", "measure") + (say(" (không đọc tên biển hiệu)", " (no names on boards)") if lacks(("máy đọc chữ", "text reader"), ("máy đọc chữ đã dựng", "text reader built")) else ""))
    elif lacks(chip):
        can.append(say("không đo được trên máy này, nhưng đọc lại ảnh giúp người khác thì được", "on this machine without measuring: second readings (reread), the eye pass on a street somebody else measured"))
    print(say("Làm được ngay: ", "Possible now: ") + "; ".join(can))
    return bad


def fetch(f):
    p = MODELS / f["to"]
    p.parent.mkdir(parents=True, exist_ok=True)
    part = p.with_name(p.name + ".part")
    for _ in range(5):
        at = part.stat().st_size if part.exists() else 0
        if at < f["bytes"]:
            try:
                q = urllib.request.Request(f["url"], headers={"User-Agent": "generic-client/1.0", **({"Range": f"bytes={at}-"} if at else {})})
                with urllib.request.urlopen(q, timeout=60) as r, open(part, "ab" if at and r.status == 206 else "wb") as o:
                    while b := r.read(1 << 20):
                        o.write(b)
                        if o.tell() > f["bytes"]:
                            break
            except OSError as e:
                print("   again:", type(e).__name__)
                continue
        if part.stat().st_size == f["bytes"]:
            break
    if not part.exists() or part.stat().st_size != f["bytes"] or sha(part) != f["sha256"]:
        if part.exists() and part.stat().st_size >= f["bytes"]:
            part.unlink()  # (ours, and wrong)
        raise SystemExit(say(f"{f['to']}: tải chưa trọn hoặc sai tệp (not the file expected). Gõ lại lệnh này.", f"{f['to']}: the download is not the file expected; run it again"))
    part.replace(p)
    have(f)


def install():
    miss = [f for f in M["files"] if not have(f)]
    for f in miss:
        print(f"  {f['to']} ({f['bytes'] / 1e6:.0f} MB)", flush=True)
        fetch(f)
    if sys.platform == "darwin" and shutil.which("swiftc") and not (WORK / "bin/ocr").exists():
        (WORK / "bin").mkdir(parents=True, exist_ok=True)
        print("  text reader", flush=True)
        subprocess.run(["swiftc", "-O", str(HERE / "measure/ocr.swift"), "-o", str(WORK / "bin/ocr")], check=True)
    if shutil.which("uv") and not ((WORK / "packages.ok").exists() and (WORK / "packages.ok").read_text() == " ".join(M["packages"])):
        print("  Python packages (kept by uv, nothing goes into the system)", flush=True)
        # torch and pycolmap each bring their own OpenMP: never in one process (the steps keep them apart as well)
        for mods in ("torch torchvision transformers cv2", "pycolmap numpy PIL", "cv2 shapely pyproj rasterio"):
            name = {"cv2": "opencv-python-headless", "PIL": "pillow"}
            pk = [p for p in M["packages"] if p.split("==")[0] in {name.get(m, m) for m in mods.split()}]
            subprocess.run(["uv", "run", "--no-project", "--python", "3.13", *sum((["--with", p] for p in pk), []), "python", "-I", "-c", "import " + mods.replace(" ", ",")], check=True)
        WORK.mkdir(parents=True, exist_ok=True)
        (WORK / "packages.ok").write_text(" ".join(M["packages"]))


def main(a):
    if "--key" in a:
        if not sys.stdin.isatty():
            print(say("Khóa phải do chính bạn gõ, trong cửa sổ dòng lệnh của mình: python3 -m pipeline street setup --key", "The key is typed by the person, in a terminal of their own: python3 -m pipeline street setup --key"))
            return 2
        t = getpass.getpass(say("Dán khóa Mapillary rồi nhấn Enter (màn hình không hiện gì): ", "Mapillary access token (not shown): ")).strip()
        if not t.startswith("MLY|"):
            print(say("Đó không phải khóa Mapillary (khóa bắt đầu bằng MLY|). Chưa lưu gì.", "That is no Mapillary token (it begins with MLY|). Nothing was stored."))
            return 1
        CONF.mkdir(parents=True, exist_ok=True)
        fd = os.open(KEY, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(t)
        os.chmod(KEY, 0o600)
        print(say("Đã lưu, chỉ mình bạn đọc được.", "Stored, readable only by you."))
        return 0
    R = look()
    bad = show(R)
    todo = [r for r in R if not r[1] and r[3] == "INSTALL"]
    if "--install" not in a:
        if todo:
            print(say(f"Chỉ khi muốn đo phố (dựng mẫu vật không cần): cài phần còn thiếu, khoảng {sum(r[4] for r in todo) / 1000:.1f} GB vào thư mục làm việc: python3 -m pipeline street setup --install. Trợ lý: hãy hỏi người dùng trước.",
                      f"Next: show this to the person (a model needs none of what follows, only uv; it is for measuring streets); when they agree: python3 -m pipeline street setup --install (about {sum(r[4] for r in todo) / 1000:.1f} GB into {WORK} and uv's own cache)"))
        return 1 if bad else 0
    if todo:
        if "--person-agreed" not in a:
            if not sys.stdin.isatty() or input(say(f"Cài khoảng {sum(r[4] for r in todo) / 1000:.1f} GB? Gõ yes: ", f"Install about {sum(r[4] for r in todo) / 1000:.1f} GB? Type yes: ")).strip().lower() != "yes":
                print(say("Chưa cài gì. Trợ lý: hãy hỏi người dùng; họ đồng ý thì: --install --person-agreed", "Nothing was installed. Ask the person; if they say yes: --install --person-agreed"))
                return 3
        install()
        bad = show(look())
    return 1 if bad else 0
