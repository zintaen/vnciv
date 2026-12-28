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
    brew = "the person runs: brew install " if sys.platform == "darwin" else "the person installs it with the system's own package tool: "
    ll = out("llama-server", "--version")
    R = [("Python 3.12+", sys.version_info >= (3, 12), "everything", "python.org or uv python install 3.13", 0),
         ("git", bool(shutil.which("git")), "everything", brew + "git", 0),
         ("uv", bool(shutil.which("uv")), "measuring", brew + "uv", 40),
         ("gh, signed in", bool(shutil.which("gh")) and bool((g := out("gh", "auth", "status")) and g.returncode == 0), "claim, submit", brew + "gh, then in their own terminal: gh auth login", 40),
         ("graphics chip", mac or cuda, "measuring at a usable speed", "a Mac with an M chip, or Linux with an NVIDIA card (not tried yet)", 0),
         ("16 GB memory", mem >= 15.5, "measuring (up to 6 GB at a time)", f"this machine has {mem:.0f} GB", 0),
         ("25 GB disk", free >= 25, "photos and models", f"{free:.0f} GB free at {p}", 0),
         ("llama-server", bool(ll), "reading signs and boards", brew + "llama.cpp (Linux: a release of github.com/ggml-org/llama.cpp)", 60)]
    if sys.platform == "darwin":
        R += [("swiftc", bool(shutil.which("swiftc")), "the text reader", "the person runs: xcode-select --install", 1500),
              ("text reader built", (WORK / "bin/ocr").exists(), "reading boards", "INSTALL", 1)]
    else:
        R += [("text reader", False, "reading boards", "only on macOS: names on boards are then left to the eye", 0)]
    miss = [f for f in M["files"] if not have(f)]
    R += [("models", not miss, "finding and reading things", "INSTALL", round(sum(f["bytes"] for f in miss) / 1e6)),
          ("Python packages", (WORK / "packages.ok").exists() and (WORK / "packages.ok").read_text() == " ".join(M["packages"]), "measuring", "INSTALL", M["packages_mb"]),
          ("Mapillary key", key_state() == "ok", "photos", {"missing": "the person: mapillary.com/dashboard/developers, register an application (free, only 'read'), then in their own terminal: python3 -m pipeline street setup --key", "open to others": f"chmod 600 {KEY}"}.get(key_state(), ""), 0)]
    return R


def show(R):
    print(f"{platform.system()} {platform.machine()}; work folder {WORK}; key and settings in {CONF}")
    for n, ok, why, how, mb in R:
        print(f"  {'ok ' if ok else '-- '} {n:20} for {why}" + ("" if ok else f"\n        {'would be installed into the work folder' if how == 'INSTALL' else how}{f' (about {mb} MB)' if mb else ''}"))
    bad = {n for n, ok, *_ in R if not ok}
    can = ["list, check"]
    if "gh, signed in" not in bad:
        can.append("claim, submit")
    if not bad & {"graphics chip", "uv", "models", "Python packages", "Mapillary key", "llama-server", "16 GB memory", "25 GB disk"}:
        can.append("measure" + (" (no names on boards)" if bad & {"text reader", "text reader built"} else ""))
    elif "graphics chip" in bad:
        can.append("on this machine without measuring: second readings (reread), the eye pass on a street somebody else measured, entities (models)")
    print("Possible now: " + "; ".join(can))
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
        raise SystemExit(f"{f['to']}: the download is not the file expected; run it again")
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
            print("The key is typed by the person, in a terminal of their own: python3 -m pipeline street setup --key")
            return 2
        t = getpass.getpass("Mapillary access token (not shown): ").strip()
        if not t.startswith("MLY|"):
            print("That is no Mapillary token (it begins with MLY|). Nothing was stored.")
            return 1
        CONF.mkdir(parents=True, exist_ok=True)
        fd = os.open(KEY, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(t)
        os.chmod(KEY, 0o600)
        print("Stored, readable only by you.")
        return 0
    R = look()
    bad = show(R)
    todo = [r for r in R if not r[1] and r[3] == "INSTALL"]
    if "--install" not in a:
        if todo:
            print(f"Next: show this to the person; when they agree: python3 -m pipeline street setup --install (about {sum(r[4] for r in todo) / 1000:.1f} GB into {WORK} and uv's own cache)")
        return 1 if bad else 0
    if todo:
        if "--person-agreed" not in a:
            if not sys.stdin.isatty() or input(f"Install about {sum(r[4] for r in todo) / 1000:.1f} GB? Type yes: ").strip().lower() != "yes":
                print("Nothing was installed. Ask the person; if they say yes: --install --person-agreed")
                return 3
        install()
        bad = show(look())
    return 1 if bad else 0
