"""A stranger's recipe, built and pictured where it can harm nobody. For maintainers; pipeline/review.py calls it.

    uv run --no-project --with e2b python tools/review_box.py FOLDER NAME        FOLDER holds in/recipe.py and in/figures.json, as git has them
    uv run --no-project --with e2b python tools/review_box.py --image            once, and after a new Blender: makes the image both boxes start from

Two sandboxes (E2B, Linux), each thrown away afterwards. The first has no net and no key: it runs the recipe with tools/blender/build_recipe.py, at most 30 minutes, and
only files of the names a recipe may write come out, by name, size and first bytes. The second never runs anything of the stranger's: main's own code holds the
files against the standard and against the old model and takes the pictures (tools/model_pairs.py); its net is shut before the files go in. Then FOLDER has
new/ (the built files: take these for the game, the recipe need not run on anybody's own computer), pics/ and state.json {state: making | ready | failed, words}.
The key of E2B stays here: from the environment, or ~/.config/vnciv/e2b.env (E2B_API_KEY=...)."""
import gzip
import io
import json
import os
import re
import subprocess
import sys
import tarfile
import time
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IMAGE = os.environ.get("VNCIV_REVIEW_IMAGE", "vnciv-review")
BLENDER = "blender-5.3.0-linux-x64"
SHA256 = "dacb8264197a3f7fda6001285a5a506fc97ee943881261c2c3bd63c882f22e05"  # of that file, as blender.org gives it
REPO = "https://github.com/zintaen/vnciv.git"
HOME = "/home/user"  # (notes for a box lie in box/ there: in /tmp a file of the user cannot be written a second time)
ONE, ALL = 60_000_000, 150_000_000  # bytes of one built file, unpacked, and of all
MINUTES = 30
PICTURE = re.compile(r"[a-z0-9-]{1,60}\.(?:jpg|png)")
LEFT_OUT = re.compile(r"(^|/)(places\.json|\.env[^/]*|[^/]*\.env)$")


def image():
    from e2b import Template
    t = (Template().from_ubuntu_image("24.04").set_user("root")
         .apt_install(["git", "curl", "xz-utils", "python3-pip", "python3-numpy", "python3-pil", "libx11-6", "libxrender1", "libxi6", "libxxf86vm1", "libxfixes3", "libxkbcommon0", "libsm6", "libice6", "libgl1", "libegl1", "libgomp1"])
         .run_cmd("pip install --break-system-packages playwright==1.65.2")
         .run_cmd(f"curl -fsSL https://download.blender.org/release/Blender5.3/{BLENDER}.tar.xz -o /tmp/b.tar.xz && echo '{SHA256}  /tmp/b.tar.xz' | sha256sum -c && tar xJf /tmp/b.tar.xz -C /opt && ln -s /opt/{BLENDER}/blender /usr/local/bin/blender && rm /tmp/b.tar.xz")
         .run_cmd("playwright install-deps chromium").set_user("user").set_workdir(HOME)
         .run_cmd("playwright install chromium")
         .run_cmd(f"git clone -q --depth 1 {REPO} {HOME}/vnciv && cd {HOME}/vnciv && python3 tools/store.py pull --web"))
    print(Template.build(t, IMAGE, cpu_count=8, memory_mb=8192, on_build_logs=lambda e: print(str(e)[:240], flush=True)))


def git(*a, raw=False):
    r = subprocess.run(["git", *a], cwd=ROOT, capture_output=True, check=True).stdout
    return r if raw else r.decode().strip()


def tree(baked, rev="HEAD"):
    """What this checkout's commit has other than the image's: a tar, and the paths that are gone. Never the list of places, never a file of keys."""
    if subprocess.run(["git", "cat-file", "-e", baked + "^{commit}"], cwd=ROOT, capture_output=True).returncode:
        git("fetch", "-q", "--no-tags", REPO, baked)
    rows = [r.split("\t") for r in git("-c", "core.quotepath=off", "diff", "--no-renames", "--name-status", baked, rev).splitlines()]
    b = io.BytesIO()
    with tarfile.open(fileobj=b, mode="w:gz", compresslevel=3) as t:
        for s, f in rows:
            if s != "D" and not LEFT_OUT.search(f):
                x = git("show", f"{rev}:{f}", raw=True)
                i = tarfile.TarInfo(f)
                i.size = len(x)
                t.addfile(i, io.BytesIO(x))
    return b.getvalue(), [f for s, f in rows if s == "D"]


class Box:
    def __init__(self, net):
        from e2b import Sandbox
        from e2b.exceptions import RateLimitException
        for left in range(60, -1, -1):  # (all places of the account may be taken: half an hour's patience)
            try:
                self.s = Sandbox.create(IMAGE, timeout=(MINUTES + 25) * 60, allow_internet_access=net, network={"allow_public_traffic": False})
                return
            except RateLimitException:
                if not left:
                    raise
                time.sleep(30)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.s.kill()

    def sh(self, cmd, minutes=5):
        """-> (exit code, the end of what it said). The line may drop meanwhile: it runs apart from it."""
        self.s.files.write("/home/user/box/run.sh", cmd)
        self.s.commands.run("rm -f /home/user/box/code; setsid nohup sh -c 'bash /home/user/box/run.sh > /home/user/box/said 2>&1 < /dev/null; echo $? > /home/user/box/code' > /dev/null 2>&1 &", timeout=30)
        end = time.monotonic() + minutes * 60
        while time.monotonic() < end:
            time.sleep(3)
            c = self.s.commands.run("head -c 8 /home/user/box/code 2>/dev/null || true", timeout=60).stdout.strip()
            if c:
                return int(c) if c.isdigit() else 1, self.s.commands.run("tail -c 6000 /home/user/box/said", timeout=60).stdout
        return 124, f"not ready after {minutes} minutes"

    def lay(self):
        """this checkout's commit over the image's"""
        t, gone = tree(self.s.commands.run(f"git -C {HOME}/vnciv rev-parse HEAD").stdout.strip())
        self.s.files.write("/home/user/box/tree.tgz", t, request_timeout=600)
        self.s.files.write("/home/user/box/gone", "\n".join(gone))
        c, said = self.sh(f"cd {HOME}/vnciv && xargs -d '\\n' -r rm -f < /home/user/box/gone && tar xzf /home/user/box/tree.tgz")
        if c:
            raise SystemExit("Không đưa được mã đang dùng vào hộp cát: " + said[-300:])

    def get(self, path, most):
        """a file's bytes, asked for its size first; None: there is none"""
        try:
            n = self.s.files.get_info(path).size
        except Exception:
            return None
        if n > most:
            raise SystemExit(f"Tệp {path.rsplit('/', 1)[-1]} quá nặng: {n / 1e6:.0f} MB, nhiều nhất {most / 1e6:.0f} MB.")
        return bytes(self.s.files.read(path, format="bytes", request_timeout=600))[:most]


def outputs(name, key):
    """What a recipe may write, by name"""
    v = key.removeprefix("veh=") if key.startswith("veh=") else name
    return [f"{name}.glb", f"{name}_lod1.glb", f"{name}_lod2.glb", f"{name}_parked.glb.gz", f"{name}_parked-close.glb.gz", f"pieces/{name}.glb", *([f"pieces/{v}.glb.gz"] if re.fullmatch(r"[a-z0-9_]{3,64}", v) else []), "row.json"]


def good(n, b):
    """Is this built file what its name says? (looked at here, opened only in the second box)"""
    if n == "row.json":
        try:
            return len(b) < 200_000 and isinstance(json.loads(b), dict)
        except (ValueError, RecursionError):
            return False
    if n.endswith(".gz"):
        z = zlib.decompressobj(31)
        try:
            b = z.decompress(b, ONE)
        except zlib.error:
            return False
        if z.unconsumed_tail:
            return False
    return b[:4] == b"glTF" and int.from_bytes(b[8:12], "little") == len(b)


def clean(s):
    return re.sub(r"[^\x20-\x7e\u00a0-\u00ac\u00ae-\u1eff\n]|[\u061c\u180e]", "?", s)


def make(d, name):
    F = json.loads((d / "in/figures.json").read_text(encoding="utf-8"))
    key, R = str(F.get("key") or name), f"{HOME}/vnciv/tools/blender/recipes/{name}"
    got, whole = {}, 0
    with Box(net=False) as box:
        box.lay()
        for n in ("recipe.py", "figures.json"):
            box.s.files.write(f"{R}/{n}", (d / "in" / n).read_bytes())
        c, said = box.sh(f"cd {HOME}/vnciv && ulimit -f 400000 && timeout {MINUTES * 60} python3 tools/blender/build_recipe.py {name} {HOME}/out", MINUTES + 1)
        (d / "build.txt").write_text(clean(said), encoding="utf-8")
        if c:
            return "failed", "Không dựng được mẫu từ công thức này." if c != 124 else f"Dựng quá {MINUTES} phút, đã dừng."
        for n in outputs(name, key):
            b = box.get(f"{HOME}/out/{n}", ONE)
            if b is not None:
                whole += len(b)
                if whole > ALL or not good(n, b):
                    return "failed", f"Tệp dựng ra {n} không dùng được hoặc quá nặng."
                got[n] = b
    if f"{name}.glb" not in got:
        return "failed", "Công thức chạy xong nhưng không ghi ra mẫu."
    for n, b in got.items():
        (d / "new" / n).parent.mkdir(parents=True, exist_ok=True)
        (d / "new" / n).write_bytes(b)
    with Box(net=True) as box:
        box.lay()
        c, said = box.sh(f"cd {HOME}/vnciv && python3 tools/store.py pull --web | tail -2", 15)
        box.s.update_network({"deny_out": ["0.0.0.0/0"]})
        if not box.s.commands.run("curl -s -m 5 -o /dev/null https://github.com && echo open || true").stdout.strip() == "":
            raise SystemExit("Mạng của hộp thứ hai không ngắt được, nên không mở tệp trong đó.")
        for n, b in {**got, "figures.json": (d / "in/figures.json").read_bytes()}.items():
            box.s.files.write(f"{HOME}/new/{n}", b, request_timeout=600)
        box.s.files.write("/home/user/box/key", key)
        c, said = box.sh(f'cd {HOME}/vnciv && ulimit -v 7000000000 2>/dev/null; python3 tools/model_pairs.py "$(cat /home/user/box/key)" {HOME}/new/{name}.glb {HOME}/pics', 20)
        (d / "pairs.txt").write_text(clean(said), encoding="utf-8")
        b = box.get(f"{HOME}/pics/pairs.json", 1_000_000)
        if b is None:
            return "failed", "Mẫu dựng được, nhưng không mở được để so và chụp hình."
        P = json.loads(b)
        for x in [*P["pairs"], *P["outlines"]]:
            f = box.get(f"{HOME}/pics/{x['file']}", 6_000_000) if PICTURE.fullmatch(str(x["file"])) else None
            if f is None or f[:3] != b"\xff\xd8\xff" and f[:8] != b"\x89PNG\r\n\x1a\n":
                return "failed", "Hình chụp không đọc được."
            (d / "pics").mkdir(exist_ok=True)
            (d / "pics" / x["file"]).write_bytes(f)
        (d / "pics/pairs.json").write_bytes(b)
    return "ready", f"{len(P['pairs'])} hình."


def put(d, state, words=""):
    t = d / "state.part"
    t.write_text(json.dumps(dict(state=state, words=words, at=int(time.time())), ensure_ascii=False), encoding="utf-8")
    t.replace(d / "state.json")


def main(a):
    f = Path.home() / ".config/vnciv/e2b.env"
    if "E2B_API_KEY" not in os.environ and f.exists():
        os.environ.update(re.findall(r"^(?:export )?(E2B_API_KEY)=[\"']?([^\"'\s]+)", f.read_text(), re.M))
    if a == ["--image"]:
        return image()
    if len(a) != 2 or not re.fullmatch(r"[a-z][a-z0-9_]{2,63}", a[1]):
        raise SystemExit(__doc__)
    d = Path(a[0])
    put(d, "making")
    if "E2B_API_KEY" not in os.environ:
        return put(d, "failed", "Máy này chưa có khoá E2B nên không dựng thử được.")
    try:
        put(d, *make(d, a[1]))
    except BaseException as e:
        put(d, "failed", str(e) if isinstance(e, SystemExit) and isinstance(e.code, str) else "Hộp cát dừng giữa chừng, hãy thử lại.")
        (d / "error.txt").write_text(f"{type(e).__name__}: {clean(str(e))[:2000]}", encoding="utf-8")
        raise


if __name__ == "__main__":
    main(sys.argv[1:])
